# NOTE: No "from __future__ import annotations" — FastAPI 0.111 bug with 204 routes
from datetime import datetime, UTC

import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool

from app.config import Settings, get_settings
from app.constants import Tables
from app.core import minio_client
from app.core.atomic import update_list
from app.core.logging import get_logger
from app.core.throttle import spend_message_budget
from app.core.paging import fetch_all
from app.core.uploads import clean_image, read_capped
from app.services import receipt_scan
from app.routers.settlements import valid_payment_url
from app.dependencies import _is_admin, _own_names, act_as, get_current_user, require_owner_or_admin
from app.models.expense import (
    ClaimItemRequest,
    CreateExpenseRequest,
    CreateExpenseShareInput,
    Expense,
    ReopenShareRequest,
    SetOwnShareRequest,
)
from app.routes import ExpenseRoutes
from app.core.database import supabase
from app.services import change_messages, notification_service
from app.services.discord_bot import escape_markdown
from app import messages as M

logger = get_logger(__name__)
router = APIRouter(prefix=ExpenseRoutes.PREFIX, tags=["expenses"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_RECEIPT_MAX_BYTES = 15 * 1024 * 1024


def _own_receipt_url(url: str | None) -> str | None:
    """Only a photo this app stored: the URL is shown to others as an image and a link."""
    if url and not (minio_client.key_from_url(url) or "").startswith("receipt/"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Upload de bon opnieuw.")
    return url or None


def _check_known_people(names: list[str]) -> None:
    """Everyone on a bill must be a member (or a placeholder profile): a typo would create somebody who owes money
    and can never pay it, and no screen would ever show them."""
    wanted = {n for n in names if n}
    if not wanted:
        return
    try:
        known = {p["name"] for p in fetch_all(lambda: supabase.table(Tables.PROFILES).select("name").order("name"))}
    except Exception as e:
        logger.error("Failed to check the people on an expense: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    unknown = sorted(wanted - known)
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Onbekende deelnemer: {', '.join(unknown[:3])}. Kies iemand uit de lijst.",
        )


def _store_receipt(content: bytes) -> dict:
    content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP"})
    try:
        return {"url": minio_client.upload_bytes(f"receipt/{uuid.uuid4().hex}.{ext}", content, content_type)}
    except Exception as e:
        logger.error("Receipt upload failed: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Uploaden mislukt. Probeer het opnieuw.")


@router.post(ExpenseRoutes.RECEIPT, status_code=status.HTTP_201_CREATED)
async def upload_receipt(file: UploadFile = File(...), _: str = Depends(get_current_user)):
    content = await read_capped(file, _RECEIPT_MAX_BYTES)
    return await run_in_threadpool(_store_receipt, content)


_JUST_CHANGED = "Dit is net veranderd. Ververs de pagina."
_IN_SETTLEMENT = "Dit aandeel zit in een afrekening; rond die af onder Afrekenen."


def _utcnow() -> str:
    return datetime.now(UTC).isoformat()


def _share_rows(expense_id: str, paid_by: str, shares: list) -> list[dict]:
    """The rows of a split. Every row gets the same fields: with a bulk insert, Supabase fills a field some
    rows leave out with NULL rather than the column default, which the not-null status column rejects."""
    now = _utcnow()
    return [
        {
            "expense_id": expense_id,
            "participant": s.participant,
            "amount": s.amount,
            "status": "confirmed" if s.participant == paid_by else "pending",
            "confirmed_at": now if s.participant == paid_by else None,
        }
        for s in shares
    ]


def expense_in_open_settlement(expense_id: str) -> bool:
    """True while any share of this expense is part of a settlement that
    isn't confirmed yet. Shared with the admin endpoints, so an admin can't
    pull an expense out from under a payment in progress either."""
    try:
        rows = (
            supabase.table(Tables.EXPENSE_SHARES)
            .select("id")
            .eq("expense_id", expense_id)
            .neq("status", "confirmed")
            .not_.is_("settlement_id", "null")
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to check settlements for expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return bool(rows)


def share_in_open_settlement(share_id: str) -> bool:
    """True while this share is part of a settlement that isn't confirmed yet."""
    try:
        row = (
            supabase.table(Tables.EXPENSE_SHARES)
            .select("status, settlement_id")
            .eq("id", share_id)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to check settlement of share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return bool(row) and bool(row[0].get("settlement_id")) and row[0].get("status") != "confirmed"



class _One:
    def __init__(self, data):
        self.data = data


def _first(result) -> _One:
    """The one row a `.limit(1)` read returned, or an empty answer. `.single()` raises on no row, which came out as a
    503 'Databasefout' instead of a 404."""
    rows = result.data or []
    return _One(rows[0] if rows else None)


@router.get(ExpenseRoutes.LIST, response_model=list[Expense])
def list_expenses(_: str = Depends(get_current_user)):
    try:
        expenses = fetch_all(lambda: (
            supabase.table(Tables.EXPENSES)
            .select("*")
            .order("date", desc=True)
            .order("created_at", desc=True)
            .order("id")
        ))
    except Exception as e:
        logger.error("Failed to list expenses: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not expenses:
        return []

    # Every share, not `in_(<every expense id>)`: that puts all the ids in the URL, which a proxy
    # refuses once there are a few hundred expenses.
    try:
        shares = fetch_all(lambda: supabase.table(Tables.EXPENSE_SHARES).select("*").order("id"))
    except Exception as e:
        logger.error("Failed to fetch expense shares: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    shares_by_expense: dict = {}
    for share in shares:
        eid = share["expense_id"]
        shares_by_expense.setdefault(eid, []).append(share)

    for expense in expenses:
        expense["shares"] = shares_by_expense.get(expense["id"], [])

    return expenses


@router.post(ExpenseRoutes.LIST, status_code=status.HTTP_201_CREATED)
def create_expense(
    body: CreateExpenseRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    spend_message_budget(current_user)
    paid_by = act_as(current_user, body.paid_by)
    payment_url = valid_payment_url(body.payment_url)
    receipt_url = _own_receipt_url(body.receipt_url)
    _check_known_people([paid_by] + [s.participant for s in body.shares])
    # Only sent when used, so ordinary bills keep working before migrations v2.45 and v2.48.
    extra = ({"open_split": True} if body.open_split else {}) | ({"payment_url": payment_url} if payment_url else {})
    if receipt_url:
        extra["receipt_url"] = receipt_url
    if body.receipt_items:
        extra["receipt_items"] = [{**i.model_dump(), "claimed_by": None} for i in body.receipt_items]
    try:
        result = supabase.table(Tables.EXPENSES).insert({
            "paid_by":         paid_by,
            "amount":          body.amount,
            "currency":        body.currency,
            "description":     body.description,
            "date":            body.date,
            "linked_event_id": body.linked_event_id or None,
            **extra,
        }).execute()
    except Exception as e:
        logger.error("Failed to create expense: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not result.data:
        logger.error("Expense insert returned no data")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    expense_id = result.data[0]["id"]

    if body.shares:
        # The amount is the whole bill, so the payer's own part of it is
        # already paid — it's recorded as settled instead of owed to themselves.
        try:
            supabase.table(Tables.EXPENSE_SHARES).insert(_share_rows(expense_id, paid_by, body.shares)).execute()
        except Exception as e:
            logger.error("Failed to insert expense shares for expense %s: %s", expense_id, e)
            # Don't leave a bill behind with nobody owing anything on it —
            # trying again would just make a second one.
            try:
                supabase.table(Tables.EXPENSES).delete().eq("id", expense_id).execute()
            except Exception as cleanup_error:
                logger.error("Failed to remove expense %s after its shares failed: %s", expense_id, cleanup_error)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    background_tasks.add_task(_announce_expense, settings.discord_bot_token, body, paid_by)


def _announce_expense(bot_token: str, body: CreateExpenseRequest, paid_by: str) -> None:
    # Who it is for: the trip's people, and always whoever shares in the bill.
    trip_names = notification_service.trip_names_for_day(body.linked_event_id)
    if trip_names is not None:
        trip_names = trip_names | {s.participant for s in body.shares} | {paid_by}

    notification_service.broadcast_category_dm(
        bot_token,
        notification_service.NotificationCategory.EXPENSE_CREATED,
        M.DM_EXPENSE_CREATED.format(
            paid_by=escape_markdown(paid_by),
            amount=body.amount,
            currency=escape_markdown(body.currency),
            description=escape_markdown(body.description),
        ),
        trip_names=trip_names,
    )


def _split_of(paid_by: str, amount: float, currency: str, shares: list[tuple[str, float]]) -> tuple:
    """The money side of a bill in a comparable form: who paid how much, split over whom."""
    return (paid_by, round(float(amount) * 100), currency,
            sorted((name, round(float(value) * 100)) for name, value in shares))


def _check_open_edit(old: dict, shares: list[dict], paid_by: str, body: CreateExpenseRequest) -> None:
    """An open bill keeps the amounts people filled in, so the total may not drop below them."""
    claimed = sum(round(float(s["amount"]) * 100) for s in shares)
    if round(body.amount * 100) < claimed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Er is al {claimed / 100:.2f} ingevuld, dus het totaal kan niet lager.",
        )
    if shares and (paid_by != old["paid_by"] or body.currency != old["currency"]):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Er zijn al bedragen ingevuld, dus de betaler en valuta staan vast.",
        )


@router.put(ExpenseRoutes.MY_SHARE, status_code=status.HTTP_204_NO_CONTENT)
def set_own_share(expense_id: str, body: SetOwnShareRequest, current_user: str = Depends(get_current_user)):
    """Fill in, change or (with 0) remove what you owe on an open bill."""
    try:
        rows = supabase.table(Tables.EXPENSES).select("*").eq("id", expense_id).execute().data
        shares = supabase.table(Tables.EXPENSE_SHARES).select("*").eq("expense_id", expense_id).execute().data
    except Exception as e:
        logger.error("Failed to fetch expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uitgave niet gevonden.")
    expense = rows[0]
    if not expense.get("open_split"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="De betaler heeft deze uitgave al verdeeld.")
    if expense.get("receipt_items"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Kies je onderdelen van de bon.")

    # Filled in before a rename it stands under the name of then.
    me = _own_names(current_user) | {current_user}
    mine = next((s for s in shares if s["participant"] in me), None)
    is_payer = expense["paid_by"] in me
    if mine and not is_payer and (mine["status"] != "pending" or mine.get("settlement_id")):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Je hebt dit bedrag al betaald of het zit in een afrekening. Het staat nu vast.",
        )
    others = sum(round(float(s["amount"]) * 100) for s in shares if s is not mine)
    left = round(float(expense["amount"]) * 100) - others
    cents = round(body.amount * 100)
    if cents > left:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Er staat nog {left / 100:.2f} open. Vul niet meer in dan dat.",
        )

    inserted = None
    try:
        if cents == 0:
            if mine:
                supabase.table(Tables.EXPENSE_SHARES).delete().eq("id", mine["id"]).execute()
        elif mine:
            supabase.table(Tables.EXPENSE_SHARES).update({"amount": cents / 100}).eq("id", mine["id"]).execute()
        else:
            row = _share_rows(expense_id, expense["paid_by"], [CreateExpenseShareInput(participant=current_user, amount=cents / 100)])
            inserted = supabase.table(Tables.EXPENSE_SHARES).insert(row).execute().data
        if cents > 0:
            _undo_if_over(expense, expense_id, mine, inserted if not mine else None)
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to set the share of %s on expense %s: %s", current_user, expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _undo_if_over(expense: dict, expense_id: str, before: dict | None, inserted: list[dict] | None) -> None:
    """Two members filling in their part at the same moment each saw room for theirs. Looked at again after writing:
    if together they are over the bill, this change is taken back, and its author is asked to try again."""
    after = supabase.table(Tables.EXPENSE_SHARES).select("id, amount").eq("expense_id", expense_id).execute().data or []
    if sum(round(float(s["amount"]) * 100) for s in after) <= round(float(expense["amount"]) * 100):
        return
    if before:
        supabase.table(Tables.EXPENSE_SHARES).update({"amount": before["amount"]}).eq("id", before["id"]).execute()
    elif inserted:
        supabase.table(Tables.EXPENSE_SHARES).delete().eq("id", inserted[0]["id"]).execute()
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Iemand anders vulde net tegelijk iets in. Kijk wat er nog open staat en probeer het opnieuw.",
    )


def _edited_items(old: list[dict], body: CreateExpenseRequest) -> list[dict]:
    """The new lines of a receipt, keeping who claimed which. A claimed line may be renamed, not repriced or removed."""
    new = {i.id: i for i in body.receipt_items or []}
    for item in old:
        kept = new.get(item["id"])
        if item.get("claimed_by") and (kept is None or round(kept.amount * 100) != round(item["amount"] * 100)):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{item['claimed_by']} heeft \"{item['label']}\" gekozen, dus dat onderdeel staat vast.",
            )
    claimed = {i["id"]: i.get("claimed_by") for i in old}
    return [{**i.model_dump(), "claimed_by": claimed.get(i.id)} for i in new.values()]


def _scan_receipt(content: bytes) -> dict:
    photo, _, _ = clean_image(content, {"JPEG", "PNG", "WEBP"})
    try:
        return {"text": receipt_scan.read_receipt(photo)}
    except Exception as e:
        logger.error("Reading a receipt failed: %s", e, exc_info=True)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="De bon lezen is niet gelukt. Typ de regels zelf.")


@router.post(ExpenseRoutes.RECEIPT_SCAN)
async def scan_receipt(file: UploadFile = File(...), _: str = Depends(get_current_user)):
    """The text on a photo of a receipt, a line per row. The app turns it into the lines of the bill."""
    content = await read_capped(file, _RECEIPT_MAX_BYTES)
    # Seconds of work: in the threadpool, or the whole app waits for it.
    return await run_in_threadpool(_scan_receipt, content)


@router.put(ExpenseRoutes.ITEM, status_code=status.HTTP_204_NO_CONTENT)
def claim_item(expense_id: str, item_id: str, body: ClaimItemRequest, current_user: str = Depends(get_current_user)):
    """Take a line of the receipt as yours, or give it back. Your share is the sum of your lines."""
    expense, shares = _receipt_bill(expense_id)
    me = _own_names(current_user) | {current_user}
    # The name their lines and share are already under: one person, one share.
    as_name = next((s["participant"] for s in shares if s["participant"] in me), None) or next(
        (i["claimed_by"] for i in expense["receipt_items"] if i.get("claimed_by") in me), current_user)
    _refuse_fixed_share(expense, shares, as_name, "Je hebt dit bedrag al betaald of het zit in een afrekening. Het staat nu vast.")

    def change(items: list, _row: dict) -> list | None:
        item = _line(items, item_id)
        holder = item.get("claimed_by")
        if holder and holder not in me:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"{holder} heeft dit al gekozen.")
        item["claimed_by"] = as_name if body.claim else None
        return items

    _, items = update_list(Tables.EXPENSES, expense_id, "receipt_items", change, jsonb=True, not_found="Uitgave niet gevonden.")
    _sum_share(expense, shares, items, as_name)


def assign_receipt_item(expense_id: str, item_id: str, participant: str | None) -> None:
    """The admin's version: hand a line to any member, or to nobody, whoever had it. Shares that are paid or in a
    settlement stand for an admin too; setting such a share back to open comes first."""
    expense, shares = _receipt_bill(expense_id)
    holder = _line(expense["receipt_items"], item_id).get("claimed_by")
    if holder == participant:
        return
    for person in (holder, participant):
        if person:
            _refuse_fixed_share(expense, shares, person,
                                f"Het aandeel van {person} is al betaald of zit in een afrekening. Zet het eerst terug op openstaand.")

    def change(items: list, _row: dict) -> list | None:
        item = _line(items, item_id)
        if item.get("claimed_by") != holder:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Iemand anders heeft dit net aangepast. Probeer opnieuw.")
        item["claimed_by"] = participant
        return items

    _, items = update_list(Tables.EXPENSES, expense_id, "receipt_items", change, jsonb=True, not_found="Uitgave niet gevonden.")
    for person in (holder, participant):
        if person:
            _sum_share(expense, shares, items, person)


def _receipt_bill(expense_id: str) -> tuple[dict, list[dict]]:
    try:
        rows = supabase.table(Tables.EXPENSES).select("*").eq("id", expense_id).execute().data
        shares = supabase.table(Tables.EXPENSE_SHARES).select("*").eq("expense_id", expense_id).execute().data
    except Exception as e:
        logger.error("Failed to fetch expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows or not rows[0].get("receipt_items"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bon niet gevonden.")
    return rows[0], shares


def _line(items: list[dict], item_id: str) -> dict:
    item = next((i for i in items if i["id"] == item_id), None)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Onderdeel niet gevonden.")
    return item


def _refuse_fixed_share(expense: dict, shares: list[dict], person: str, detail: str) -> None:
    """The payer's own share counts as paid from the start, so it never stands in the way."""
    share = next((s for s in shares if s["participant"] == person), None)
    if share and person != expense["paid_by"] and (share["status"] != "pending" or share.get("settlement_id")):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _sum_share(expense: dict, shares: list[dict], items: list[dict], person: str) -> None:
    """Sets this person's share to the sum of their lines, adding or removing the row as needed."""
    share = next((s for s in shares if s["participant"] == person), None)
    cents = sum(round(i["amount"] * 100) for i in items if i.get("claimed_by") == person)
    try:
        if cents == 0:
            if share:
                supabase.table(Tables.EXPENSE_SHARES).delete().eq("id", share["id"]).execute()
        elif share:
            supabase.table(Tables.EXPENSE_SHARES).update({"amount": cents / 100}).eq("id", share["id"]).execute()
        else:
            row = _share_rows(expense["id"], expense["paid_by"], [CreateExpenseShareInput(participant=person, amount=cents / 100)])
            supabase.table(Tables.EXPENSE_SHARES).insert(row).execute()
    except Exception as e:
        # The line stays claimed; claiming or giving back any line adds the share up again.
        logger.error("Failed to set the share of %s on expense %s: %s", person, expense["id"], e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(ExpenseRoutes.DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def update_expense(expense_id: str, body: CreateExpenseRequest, current_user: str = Depends(get_current_user)):
    """Change a bill. The description, date and event can always change; the money (amount, currency, payer, split)
    only while nobody else has paid or reported paying, so a payment never stops matching what it was for."""
    try:
        rows = supabase.table(Tables.EXPENSES).select("*").eq("id", expense_id).execute().data
        old_shares = supabase.table(Tables.EXPENSE_SHARES).select("*").eq("expense_id", expense_id).execute().data
    except Exception as e:
        logger.error("Failed to fetch expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uitgave niet gevonden.")
    old = rows[0]
    require_owner_or_admin(current_user, old["paid_by"], "Alleen de betaler kan deze uitgave aanpassen.")
    paid_by = old["paid_by"] if body.paid_by == old["paid_by"] else act_as(current_user, body.paid_by)

    if expense_in_open_settlement(expense_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze uitgave zit in een lopende afrekening. Rond die eerst af of trek hem in.",
        )

    if bool(old.get("open_split")) != body.open_split:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Van verdelen naar zelf invullen (of andersom) kan niet. Maak een nieuwe uitgave.",
        )
    # Names that were on it already may be older ones; a new one has to be somebody.
    known = {old["paid_by"], *(s["participant"] for s in old_shares)}
    _check_known_people([n for n in [paid_by, *(s.participant for s in body.shares)] if n not in known])
    payment_url = valid_payment_url(body.payment_url)
    receipt: dict = {}
    if body.receipt_url and body.receipt_url != old.get("receipt_url"):
        receipt["receipt_url"] = _own_receipt_url(body.receipt_url)
    if body.open_split:
        _check_open_edit(old, old_shares, paid_by, body)
        if body.receipt_items is not None:
            receipt["receipt_items"] = _edited_items(old.get("receipt_items") or [], body) or None
        elif sum(round(i["amount"] * 100) for i in old.get("receipt_items") or []) > round(body.amount * 100):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Het totaal kan niet lager dan de bon.")
        # Amounts filled in by hand would be overwritten by the first claim.
        if receipt.get("receipt_items") and not old.get("receipt_items") and old_shares:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Er zijn al bedragen ingevuld; een bon toevoegen kan niet meer.")

    money_changed = not body.open_split and _split_of(old["paid_by"], old["amount"], old["currency"],
                              [(s["participant"], s["amount"]) for s in old_shares]) != \
        _split_of(paid_by, body.amount, body.currency, [(s.participant, s.amount) for s in body.shares])
    if money_changed and any(
        s["participant"] != old["paid_by"] and (s["status"] != "pending" or s.get("settlement_id"))
        for s in old_shares
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Er is al (deels) betaald, dus het bedrag en de verdeling staan vast. "
                   "Pas alleen de omschrijving, datum of het evenement aan.",
        )

    touched: list[dict] = []
    try:
        supabase.table(Tables.EXPENSES).update({
            "paid_by":         paid_by,
            "amount":          body.amount,
            "currency":        body.currency,
            "description":     body.description,
            "date":            body.date,
            "linked_event_id": body.linked_event_id or None,
            **({"payment_url": payment_url} if payment_url or old.get("payment_url") else {}),
            **receipt,
        }).eq("id", expense_id).execute()
        if money_changed:
            # Row by row per person, so someone who stays in the split keeps their row.
            left = {s["participant"]: s for s in old_shares}
            added = []
            for row in _share_rows(expense_id, paid_by, body.shares):
                share = left.pop(row["participant"], None)
                if share:
                    _change_share(share, row, touched)
                else:
                    added.append(row)
            for share in left.values():
                _change_share(share, None, touched)
            if added:
                supabase.table(Tables.EXPENSE_SHARES).insert(added).execute()
    except HTTPException:
        _put_back(old, old_shares, touched)
        raise
    except Exception as e:
        logger.error("Failed to update expense %s: %s", expense_id, e)
        _put_back(old, old_shares, touched)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _change_share(share: dict, row: dict | None, touched: list[dict]) -> None:
    """Change (or with None remove) one share of an edited bill, unless its person reported paying it meanwhile."""
    query = supabase.table(Tables.EXPENSE_SHARES)
    query = query.delete() if row is None else query.update(row)
    done = query.eq("id", share["id"]).eq("status", share["status"]).is_("settlement_id", "null").execute().data
    if not done:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{share['participant']} heeft net betaald, dus het bedrag en de verdeling staan vast.",
        )
    touched.append(share)


def _put_back(old: dict, old_shares: list[dict], touched: list[dict]) -> None:
    """An edit is several writes and stopped halfway: put the bill and its shares back as they were, or a new total
    stays with the old split. Best effort: when the database is gone altogether there is nothing to do but log it."""
    try:
        supabase.table(Tables.EXPENSES).update({k: v for k, v in old.items() if k != "id"}).eq("id", old["id"]).execute()
        # Only what this edit changed: somebody's payment of a moment ago stands.
        if touched:
            supabase.table(Tables.EXPENSE_SHARES).upsert(touched, on_conflict="id").execute()
        kept = {s["id"] for s in old_shares}
        now = supabase.table(Tables.EXPENSE_SHARES).select("id").eq("expense_id", old["id"]).execute().data
        added = [s["id"] for s in now if s["id"] not in kept]
        if added:
            supabase.table(Tables.EXPENSE_SHARES).delete().in_("id", added).execute()
    except Exception as e:
        logger.error("Could not put expense %s back after a failed edit: %s", old["id"], e)


@router.delete(ExpenseRoutes.DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: str, current_user: str = Depends(get_current_user)):
    try:
        row = (
            supabase.table(Tables.EXPENSES)
            .select("paid_by")
            .eq("id", expense_id)
            .limit(1)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    row = _first(row)
    if not row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uitgave niet gevonden.")
    require_owner_or_admin(current_user, row.data["paid_by"], "Alleen de betaler kan deze uitgave verwijderen.")

    # A settlement under way was worked out including this expense; deleting
    # it now would leave that payment for the wrong amount.
    if expense_in_open_settlement(expense_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze uitgave zit in een lopende afrekening. Rond die eerst af of trek hem in.",
        )

    # What somebody paid for it, or had taken off what they are owed, would be gone without a trace.
    try:
        shares = supabase.table(Tables.EXPENSE_SHARES).select("participant, status").eq("expense_id", expense_id).execute().data or []
    except Exception as e:
        logger.error("Failed to fetch the shares of expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    payer = _own_names(row.data["paid_by"]) | {row.data["paid_by"]}
    paid = sorted({s["participant"] for s in shares if s["status"] == "confirmed" and s["participant"] not in payer})
    if paid and not _is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{', '.join(paid)} heeft hier al voor betaald. Verwijderen kan alleen een beheerder."
            if len(paid) == 1 else f"{', '.join(paid)} hebben hier al voor betaald. Verwijderen kan alleen een beheerder.",
        )

    try:
        supabase.table(Tables.EXPENSES).delete().eq("id", expense_id).execute()
    except Exception as e:
        logger.error("Failed to delete expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(ExpenseRoutes.SHARE_CLAIM)
def claim_share(share_id: str, current_user: str = Depends(get_current_user)):
    try:
        row = (
            supabase.table(Tables.EXPENSE_SHARES)
            .select("status, participant, settlement_id")
            .eq("id", share_id)
            .limit(1)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    row = _first(row)
    if not row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aandeel niet gevonden.")
    require_owner_or_admin(current_user, row.data["participant"], "Je kunt alleen je eigen aandeel als betaald melden.")
    if row.data.get("settlement_id"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_IN_SETTLEMENT)
    if row.data["status"] != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Aandeel is al geclaimd of bevestigd.")

    try:
        done = supabase.table(Tables.EXPENSE_SHARES).update({
            "status": "claimed",
            "claimed_at": _utcnow(),
        }).eq("id", share_id).eq("status", "pending").is_("settlement_id", "null").execute().data
    except Exception as e:
        logger.error("Failed to claim expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not done:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_JUST_CHANGED)

    return {"status": "claimed"}


@router.post(ExpenseRoutes.SHARE_CONFIRM)
def confirm_share(share_id: str, current_user: str = Depends(get_current_user)):
    try:
        row = (
            supabase.table(Tables.EXPENSE_SHARES)
            .select("status, settlement_id, expenses(paid_by)")
            .eq("id", share_id)
            .limit(1)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    row = _first(row)
    if not row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aandeel niet gevonden.")
    payer = (row.data.get("expenses") or {}).get("paid_by")
    require_owner_or_admin(current_user, payer, "Alleen de betaler kan dit bevestigen.")
    if row.data.get("settlement_id"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_IN_SETTLEMENT)
    # Straight from pending is fine too: cash handed over in person never gets
    # an "Ik heb betaald" from the other side.
    if row.data["status"] == "confirmed":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Aandeel is al bevestigd.")

    try:
        done = supabase.table(Tables.EXPENSE_SHARES).update({
            "status": "confirmed",
            "confirmed_at": _utcnow(),
        }).eq("id", share_id).neq("status", "confirmed").is_("settlement_id", "null").execute().data
    except Exception as e:
        logger.error("Failed to confirm expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not done:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_JUST_CHANGED)

    return {"status": "confirmed"}


@router.post(ExpenseRoutes.SHARE_REOPEN, status_code=status.HTTP_204_NO_CONTENT)
def reopen_share(
    share_id: str,
    body: ReopenShareRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """One step back by the one who paid the bill: "niet ontvangen" on a payment somebody reported, or "ontvangen" taken
    back. `body.status` is what the screen showed, so a second tap does not go back two steps."""
    try:
        rows = (
            supabase.table(Tables.EXPENSE_SHARES)
            .select("status, participant, amount, claimed_at, settlement_id, expenses(paid_by, currency, description)")
            .eq("id", share_id).execute().data
        )
    except Exception as e:
        logger.error("Failed to fetch expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aandeel niet gevonden.")
    share = rows[0]
    bill = share.get("expenses") or {}
    require_owner_or_admin(current_user, bill.get("paid_by"), "Alleen de betaler kan dit terugzetten.")
    if share.get("settlement_id"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Dit aandeel hoort bij een afrekening. Kijk onder Afrekenen.")
    if share["participant"] == bill.get("paid_by"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dit is het deel van de betaler zelf.")

    reported = body.status == "confirmed" and share.get("claimed_at")
    updates = {"status": "claimed", "confirmed_at": None} if reported else {"status": "pending", "claimed_at": None, "confirmed_at": None}
    try:
        done = (
            supabase.table(Tables.EXPENSE_SHARES).update(updates)
            .eq("id", share_id).eq("status", body.status).is_("settlement_id", "null").execute().data
        )
    except Exception as e:
        logger.error("Failed to reopen expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not done:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_JUST_CHANGED)
    if body.status == "claimed":
        base = (settings.app_url or "").rstrip("/")
        background_tasks.add_task(change_messages.tell, [share["participant"]], current_user, M.DM_SETTLEMENT_NOT_RECEIVED.format(
            creditor=escape_markdown(bill.get("paid_by") or "Iemand"), amount=float(share["amount"]),
            currency=escape_markdown(bill.get("currency") or "EUR"), link_line=f"\n{base}/finance" if base else "",
        ), "Betaling niet ontvangen")
