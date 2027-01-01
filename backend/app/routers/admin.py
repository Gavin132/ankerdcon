from datetime import date, datetime, UTC
from zoneinfo import ZoneInfo


from fastapi.concurrency import run_in_threadpool

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
import jwt

from app.config import Settings, get_settings
from app.constants import Tables
from app.core import impersonation
from app.core.atomic import update_list
from app.core.logging import get_logger
from app.core.names import name_key
from app.core.paging import fetch_all
from app.core.meal_categories import default_category_id, list_meals_with_category, require_category
from app.core.updates import build_updates
from app.dependencies import _unique_profile_name, forget_viewer, get_admin_user
from app.models.expense import AssignItemRequest
from app.models.meal_category import CreateMealCategoryRequest, MealCategory, UpdateMealCategoryRequest
from app.models.admin import (
    AdminCreateEventRequest,
    AdminCreateMealRequest,
    AdminCreateUserRequest,
    AdminSetShareStatusRequest,
    AdminUpdateEventRequest,
    AdminUpdateExpenseRequest,
    AdminUpdateMealRequest,
    AdminUpdateRideRequest,
    AdminUpdateUserRequest,
    BulkDeleteEventsRequest,
    BulkDeleteUsersRequest,
    BulkDeactivateUsersRequest,
    BulkDeleteRidesRequest,
    BulkDeleteMealsRequest,
    BulkDeleteEventGroupsRequest,
    BulkRsvpRequest,
    MergeUserRequest,
    MoveEventRequest,
    MergeUserResult,
    PlanPin,
    SetPlanPinRequest,
    BulkSetEventGroupRequest,
    CreateEventDayRequest,
    UpdateEventDayRequest,
    EventGroup,
    CreateEventGroupRequest,
    ImpersonationLogEntry,
    UpdateEventGroupRequest,
)
from app.models.parking import MoveParkingSpotRequest, ParkingSpot
from app.models.whitelist import WhitelistEntry, CreateWhitelistEntryRequest
from app.models.badge import Badge, BadgeOrderItem, CreateBadgeRequest, UpdateBadgeRequest
from app.models.calendar import Event, EventDay, HotelRoom
from app.routers.calendar import _hotel_group_key
from app.routers.expenses import assign_receipt_item, expense_in_open_settlement, share_in_open_settlement
from app.routers.rides import _notify_ride_created
from app.routers.users import keep_names_in_use
from app.routers.settlements import confirm_settlement_of_share
from app.services import change_messages
from app.services.settle_up import build_name_resolver
from app.services.reminder_scheduler import _parse_date as parse_day, countdown_date
from app.services.trip_days import move_activity_cars, move_days, rename_trip
from app.services.geocoding_service import resolve_location
from app.models.meal import Meal
from app.models.rides import CreateRideRequest, Ride
from app.models.user import User
from app.routes import AdminRoutes
from app.services import discord_bot, impersonation_log, notification_service, profile_merge
from app import messages as M
from app.core.database import supabase

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."



async def _resolve_update_coords(table: str, row_id: str, updates: dict, text_field: str, maps_field: str) -> None:
    """Re-resolves `{text_field}_lat`/`_lng` into `updates` when either the
    location text or its Maps-link override changed — using the new value
    for whichever one did, and the row's current value (one more read) for
    whichever one didn't, since combining a *new* location with a *stale*
    maps_url (or the reverse) would resolve the wrong spot, or wrongly null
    out an otherwise-still-valid pin. Leaves `updates` untouched when
    neither field is in it.
    """
    if text_field not in updates and maps_field not in updates:
        return
    text = updates.get(text_field)
    maps_url = updates.get(maps_field)
    if text_field not in updates or maps_field not in updates:
        try:
            rows = (await run_in_threadpool(lambda: supabase.table(table).select(f"{text_field}, {maps_field}").eq("id", row_id).execute())).data
        except Exception as e:
            logger.error("Failed to fetch current %s/%s for %s %s: %s", text_field, maps_field, table, row_id, e)
            rows = []
        current = rows[0] if rows else {}
        if text_field not in updates:
            text = current.get(text_field)
        if maps_field not in updates:
            maps_url = current.get(maps_field)
    coords = await resolve_location(text, maps_url)
    updates[f"{text_field}_lat"], updates[f"{text_field}_lng"] = coords if coords else (None, None)


# ── Stats ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.STATS)
def get_stats(_: str = Depends(get_admin_user)) -> dict:
    try:
        users  = supabase.table(Tables.PROFILES).select("id").execute()
        rides  = supabase.table(Tables.RIDES).select("id").execute()
        meals  = supabase.table(Tables.MEALS).select("id").execute()
        events = supabase.table(Tables.EVENTS).select("id").execute()
    except Exception as e:
        logger.error("Failed to fetch admin stats: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return {
        "users":  len(users.data),
        "rides":  len(rides.data),
        "meals":  len(meals.data),
        "events": len(events.data),
    }


# ── Users ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.USERS, response_model=list[User])
def admin_list_users(_: str = Depends(get_admin_user)) -> list[User]:
    try:
        resp = supabase.table(Tables.PROFILES).select("*").order("name").execute()
    except Exception as e:
        logger.error("Failed to list users: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    users = []
    for user in resp.data:
        user.pop("passcode", None)
        user["is_placeholder"] = profile_merge.is_placeholder(user)
        users.append(user)
    return users


def _reject_taken_aliases(aliases: list[str], member_id: str | None = None) -> None:
    """A new member may not be given a name somebody else goes by: their sign-ups are stored under it."""
    try:
        rows = supabase.table(Tables.PROFILES).select("id, name, aliases").execute().data or []
    except Exception as e:
        logger.error("Failed to check aliases against other profiles: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    taken = {name_key(n) for r in rows if not member_id or r.get("id") != member_id for n in [r["name"], *(r.get("aliases") or [])] if n}
    claimed = [a for a in aliases if name_key(a) in taken]
    if claimed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze naam hoort al bij een ander account: {', '.join(claimed)}.",
        )


@router.post(AdminRoutes.USERS, response_model=User, status_code=status.HTTP_201_CREATED)
def admin_create_user(body: AdminCreateUserRequest, _: str = Depends(get_admin_user)) -> User:
    """Create a stub profile to allowlist a new user before they log in with Discord."""
    if _unique_profile_name(body.name, by_admin=True) != body.name:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze naam is al in gebruik (of was de naam van iemand anders).",
        )
    data: dict = {"name": body.name, "is_admin": body.is_admin, "is_active": True, "is_first_login": True}
    if body.is_viewer:
        data["is_viewer"] = True
    if body.discord_id:
        data["discord_id"] = body.discord_id
    aliases = list(dict.fromkeys(a.strip() for a in body.aliases or [] if a.strip()))[:10]
    if aliases:
        _reject_taken_aliases(aliases)
        data["aliases"] = aliases
    try:
        resp = supabase.table(Tables.PROFILES).insert(data).execute()
    except Exception as e:
        logger.error("Failed to create user %s: %s", body.name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Kon gebruiker niet aanmaken.")
    return resp.data[0]


@router.post(AdminRoutes.USER_MERGE, response_model=MergeUserResult)
def admin_merge_user(source_id: str, body: MergeUserRequest, admin: str = Depends(get_admin_user)) -> MergeUserResult:
    """Folds a placeholder profile into the real member it was made for: everything the placeholder was
    on (rides, meals, trip days, expenses, ...) goes to the member, the placeholder's name becomes one of
    the member's aliases and the placeholder is deleted. `dry_run` (the default) only says what would
    move. See app/services/profile_merge.py for what is touched and in which order."""
    if source_id == body.target_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Je kunt een profiel niet met zichzelf samenvoegen. Kies een ander lid.",
        )
    try:
        rows = supabase.table(Tables.PROFILES).select("*").in_("id", [source_id, body.target_id]).execute().data or []
    except Exception as e:
        logger.error("Failed to fetch profiles %s and %s for a merge: %s", source_id, body.target_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    by_id = {r["id"]: r for r in rows}
    source, target = by_id.get(source_id), by_id.get(body.target_id)
    if not source or not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden. Ververs de pagina en probeer het opnieuw.")
    if not profile_merge.is_placeholder(source):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{source['name']} is al ingelogd en is geen placeholder. Je kunt alleen een placeholder samenvoegen: kies een ander profiel.",
        )
    if profile_merge.is_placeholder(target):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{target['name']} is zelf een placeholder en heeft nog niet ingelogd. Kies een lid dat al is ingelogd.",
        )
    if target.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{target['name']} is gedeactiveerd. Activeer het lid eerst, of kies een ander lid.",
        )

    plan = profile_merge.plan_merge(source, target)
    if not body.dry_run:
        # The server log is the audit trail for admin actions (see also impersonation and CDN deletes).
        logger.warning(
            "Merge: admin %s merges placeholder %s (%s) into %s (%s): %s, dropped %s",
            admin, source["name"], source["id"], target["name"], target["id"], plan.counts, plan.dropped,
        )
        profile_merge.execute(plan)
        forget_viewer(source["name"])
    return MergeUserResult(dry_run=body.dry_run, **plan.summary())


@router.get(AdminRoutes.IMPERSONATE_LOG, response_model=list[ImpersonationLogEntry])
def admin_impersonation_log(_: str = Depends(get_admin_user)) -> list[dict]:
    """The latest things admins did while logged in as somebody else, newest first."""
    try:
        return impersonation_log.latest()
    except Exception as e:
        logger.error("Failed to list the impersonation log (has migration v2.58 run?): %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.IMPERSONATE)
def admin_impersonate_user(
    user_id: str,
    admin: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Mints a short-lived session token for another profile, so an admin can
    browse and act in the app as that user. Mainly for guest ("dummy")
    profiles that have no Discord account and can't log in themselves, but
    works for any profile."""
    key = impersonation.signing_key(settings)
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Inloggen als gebruiker is niet geconfigureerd op deze server.",
        )
    try:
        resp = (
            supabase.table(Tables.PROFILES)
            .select("id, name, discord_id, discord_username, avatar_url, email, is_active, is_admin")
            .eq("id", user_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch profile %s for impersonation: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    profile = resp.data[0]
    if profile.get("is_active") is False:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deze gebruiker is gedeactiveerd.")
    # Acting as another admin would let one admin use (and hide behind)
    # another's account, so impersonation stops at regular members.
    if profile.get("is_admin") and profile["name"] != admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Je kunt niet inloggen als een andere admin.")
    logger.warning("Impersonation: admin %s signed in as %s (%s)", admin, profile["name"], profile["id"])
    impersonation_log.record(admin, profile["name"], impersonation_log.LOGIN)

    # get_current_user resolves this token by `sub` alone (profiles.id), so it
    # works for guest profiles without any linked login too. The metadata only
    # mirrors a real token's shape; nothing on the backend reads it.
    is_discord = bool(profile.get("discord_id")) or not profile.get("email")
    now = int(datetime.now(UTC).timestamp())
    payload: dict = {
        "iss": impersonation.ISSUER,
        "sub": profile["id"],
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + impersonation.LIFETIME_SECONDS,
        "act": {"sub": admin},  # who is really behind it (RFC 8693)
        "app_metadata": {
            "provider": "discord" if is_discord else "google",
            "providers": ["discord" if is_discord else "google"],
        },
        "user_metadata": {
            "full_name": profile["name"],
            "name": profile["name"],
            "preferred_username": profile.get("discord_username") or profile["name"],
            "provider_id": profile.get("discord_id"),
            "avatar_url": profile.get("avatar_url"),
        },
    }
    if profile.get("email"):
        payload["email"] = profile["email"]
    token = jwt.encode(payload, key, algorithm="HS256")
    return {"access_token": token, "name": profile["name"]}


def _is_past(when: object) -> bool:
    """Of an earlier day. Without a date it is not: then it is cleaned up like everything that is still to come."""
    return bool(when) and change_messages.is_over(str(when))


def _drive_no_more(names: set[str], member: str, background_tasks: BackgroundTasks) -> None:
    """The cars they were going to drive do not go: those rides are deleted, and who sat in them hears it."""
    try:
        rows = supabase.table(Tables.RIDES).select("*").execute().data or []
    except Exception as e:
        logger.error("Could not read the rides %r drives: %s", member, e)
        return
    for ride in rows:
        if ride.get("driver") not in names or ride.get("vehicle_type") != "Car" or ride.get("direction") == "Restaurant" \
                or ride.get("is_public_transport") or _is_past(ride.get("departure_time")):
            continue
        try:
            gone = supabase.table(Tables.RIDES).delete().eq("id", ride["id"]).execute().data
        except Exception as e:
            logger.error("Could not delete ride %s of %r: %s", ride["id"], member, e)
            continue
        if gone:
            background_tasks.add_task(change_messages.ride_deleted, gone[0], member)


def _last_day_of_events() -> dict[str, str]:
    last: dict[str, str] = {}
    for day in supabase.table(Tables.EVENT_DAYS).select("event_id, date").execute().data or []:
        when = parse_day(str(day.get("date") or ""))
        if when and day.get("event_id"):
            last[day["event_id"]] = max(last.get(day["event_id"], ""), when.isoformat())
    return last


def _remove_user_from_all_events(row: dict, background_tasks: BackgroundTasks, *, keep_past: bool) -> None:
    """Take a member off everything they were signed up for: ride passengers, activities, trip days, hotel
    rooms and the cars of restaurant rides (a car they drove goes, with the people in it). Their former names and
    Discord username go too, so nobody is left on a list as a ghost. Whoever loses a car or a passenger hears it.
    Each list is changed with `update_list`, so a sign-up that happens at the same moment is kept.

    `keep_past`: what is over stays as it was. Somebody who is only switched off was there, and may come back."""
    name = row["name"]
    names = {n for n in [name, row.get("discord_username"), *(row.get("aliases") or [])] if n}
    _drive_no_more(names, name, background_tasks)
    _take_back_answers(names)

    def drop(current: list, _row: dict) -> list | None:
        kept = [m for m in current if m not in names]
        return kept if len(kept) != len(current) else None

    def drop_from_cars(cars: list, _row: dict) -> list | None:
        kept = [
            {**car, "passengers": [p for p in car.get("passengers") or [] if p not in names]}
            for car in cars if car.get("name") not in names
        ]
        return kept if kept != cars else None

    last_day: dict[str, str] = {}
    if keep_past:
        try:
            last_day = _last_day_of_events()
        except Exception as e:
            logger.error("Could not read the event days to keep %r on past rooms: %s", name, e)

    def day_of(table: str, item: dict) -> object:
        if table == Tables.RIDES:
            return item.get("departure_time")
        if table == Tables.MEALS:
            return item.get("time")
        if table == Tables.EVENT_DAYS:
            return parse_day(str(item.get("date") or ""))
        return last_day.get(item.get("event_id") or "")

    for table, field, change, jsonb in [
        (Tables.RIDES, "passengers", drop, False),
        (Tables.RIDES, "restaurant_drivers", drop_from_cars, True),
        (Tables.MEALS, "participants", drop, False),
        (Tables.EVENT_DAYS, "participants", drop, False),
        (Tables.HOTEL_ROOMS, "occupants", drop, False),
    ]:
        try:
            rows = supabase.table(table).select("*").execute().data or []
        except Exception as e:
            logger.error("Cleanup %s.%s failed for %r: %s", table, field, name, e)
            continue
        for item in rows:
            if not item.get(field) or (keep_past and _is_past(day_of(table, item))):
                continue
            try:
                before, after = update_list(table, item["id"], field, change, jsonb=jsonb)
            except Exception as e:  # one stuck row must not leave the rest of the member's sign-ups behind
                logger.error("Cleanup %s.%s of %s failed for %r: %s", table, field, item["id"], name, e)
                continue
            was = before.get(field) or []
            if table != Tables.RIDES or len(was) == len(after) and was == after:
                continue
            if field == "passengers":
                background_tasks.add_task(change_messages.ride_left, item, [name], name)
            else:
                background_tasks.add_task(change_messages.activity_cars_changed, item, was, after, name)


def _take_back_answers(names: set[str]) -> None:
    """Their choice in a ticket poll that is not bought yet, and whether they look for a lift: nobody waits for those."""
    try:
        polls = [p["id"] for p in supabase.table(Tables.TICKET_POLLS).select("id, status").execute().data or [] if p["status"] != "bought"]
        if polls:
            supabase.table(Tables.TICKET_VOTES).delete().in_("poll_id", polls).in_("voter", sorted(names)).execute()
        supabase.table(Tables.TRANSPORT_ANSWERS).delete().in_("user_name", sorted(names)).execute()
    except Exception as e:
        logger.error("Could not take back the votes and answers of %s: %s", sorted(names), e)


def _after_deactivation(row: dict, settings: Settings, background_tasks: BackgroundTasks) -> None:
    """What deactivating a member also does, however it was done (one by one or in bulk): they come off every
    list that is still to come, and they get a Discord message when they allow one."""
    if row.get("name"):
        _remove_user_from_all_events(row, background_tasks, keep_past=True)
    if row.get("allow_dm", True) and row.get("discord_id"):
        try:
            discord_bot.send_deactivated_dm(settings.discord_bot_token, row["discord_id"])
        except Exception as e:
            logger.warning("Failed to send deactivation DM to %s: %s", row.get("discord_id"), e)


def _revoke_whitelist(row: dict) -> None:
    """Deleting someone must also take away their way back in: without this,
    their next login passes the whitelist and gets a brand-new profile."""
    for column in ("discord_id", "email"):
        value = row.get(column)
        if not value:
            continue
        try:
            supabase.table(Tables.WHITELIST).delete().eq(column, value.lower() if column == "email" else value).execute()
        except Exception as e:
            logger.error("Failed to remove %s from the whitelist for %s: %s", column, row.get("name"), e)


def _check_new_discord_id(row: dict, user_id: str, discord_id: str | None) -> None:
    """The Discord ID decides whose login a profile is, so it is only typed in while nobody has logged in to it,
    and never one that already belongs to another profile."""
    if not profile_merge.is_placeholder(row):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{row['name']} is al ingelogd, dus het Discord ID ligt vast.",
        )
    if not discord_id:
        return
    try:
        others = supabase.table(Tables.PROFILES).select("id, name").eq("discord_id", discord_id).execute().data or []
    except Exception as e:
        logger.error("Failed to look up Discord ID for user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    other = next((o for o in others if o["id"] != user_id), None)
    if other:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Dit Discord ID hoort al bij {other['name']}. Voeg de profielen samen of haal het daar eerst weg.",
        )


@router.put(AdminRoutes.USER_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_user(
    user_id: str,
    body: AdminUpdateUserRequest,
    background_tasks: BackgroundTasks,
    admin_name: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return

    try:
        current = (
            supabase.table(Tables.PROFILES)
            .select("name, discord_id, discord_username, email, avatar_url, is_active, allow_dm, aliases")
            .eq("id", user_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch user %s for update: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not current.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    row = current.data[0]

    # Nobody locks themselves out, so there is always an admin left.
    if row["name"] == admin_name and (body.is_admin is False or body.is_active is False or body.is_viewer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Je kunt je eigen beheerrechten of account niet uitzetten. Vraag een andere beheerder.",
        )
    if body.aliases is not None:
        had = set(row.get("aliases") or [])
        keep_names_in_use(had - set(body.aliases))
        _reject_taken_aliases([a for a in body.aliases if a not in had], user_id)

    if "discord_id" in updates:
        updates["discord_id"] = updates["discord_id"] or None
        if updates["discord_id"] != row.get("discord_id"):
            _check_new_discord_id(row, user_id, updates["discord_id"])

    try:
        resp = supabase.table(Tables.PROFILES).update(updates).eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to update user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    # The member's own requests should feel the change at once, not after the short memory of the check.
    forget_viewer(row["name"])

    # Deactivation: send DM + remove from all events
    if body.is_active is False and row.get("is_active") is not False:
        _after_deactivation(row, settings, background_tasks)


def _send_now(background_tasks: BackgroundTasks) -> None:
    """An answer that is an error drops what was still to be sent. These endpoints run in a thread, so it can go first."""
    for task in background_tasks.tasks:
        task.func(*task.args, **task.kwargs)
    background_tasks.tasks.clear()


def _report_bulk_failures(failed: int, total: int, background_tasks: BackgroundTasks | None = None) -> None:
    """A bulk action that skips items on errors must not answer "done"; the admin sees how many did not go through."""
    if failed:
        if background_tasks:
            _send_now(background_tasks)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"{failed} van {total} is niet gelukt. Ververs de pagina en probeer het opnieuw.",
        )


def _refuse_with_open_money(row: dict) -> None:
    """What is still to be paid, in either direction, would be gone for the other one too. Money with somebody who is no
    longer a member either cannot be settled any more, so that does not hold it back."""
    mine = {n for n in [row["name"], *(row.get("aliases") or [])] if n}
    try:
        resolve = build_name_resolver(supabase.table(Tables.PROFILES).select("id, name, aliases").execute().data or [])
        payer = {e["id"]: e["paid_by"] for e in fetch_all(lambda: supabase.table(Tables.EXPENSES).select("id, paid_by").order("id"))}
        shares = fetch_all(lambda: (
            supabase.table(Tables.EXPENSE_SHARES).select("id, expense_id, participant, amount, status").neq("status", "confirmed").order("id")
        ))
    except Exception as e:
        logger.error("Could not look up the open money of %s: %s", row["name"], e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    others: set[str] = set()
    for share in shares:
        pair = (share["participant"], payer.get(share["expense_id"], share["participant"]))
        if float(share.get("amount") or 0) <= 0 or (pair[0] in mine) == (pair[1] in mine):
            continue
        other = pair[1] if pair[0] in mine else pair[0]
        if resolve(other):
            others.add(other)
    if others:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{row['name']} heeft nog geld openstaan met {', '.join(sorted(others))}. Rond dat eerst af, of zet Account actief uit.",
        )


def _forget_phones(name: str) -> None:
    """Otherwise the next member with this name has their messages on this phone."""
    try:
        supabase.table(Tables.PUSH_SUBSCRIPTIONS).delete().eq("user_name", name).execute()
    except Exception as e:
        logger.error("Could not remove the phones of %s: %s", name, e)


@router.delete(AdminRoutes.USER_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_user(
    user_id: str,
    background_tasks: BackgroundTasks,
    admin_name: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    try:
        current = supabase.table(Tables.PROFILES).select("name, discord_id, discord_username, email, allow_dm, aliases").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for deletion: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not current.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    row = current.data[0]
    if row.get("name") == admin_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Je kunt je eigen account niet verwijderen. Vraag een andere beheerder.",
        )

    if row.get("name"):
        _refuse_with_open_money(row)
        _remove_user_from_all_events(row, background_tasks, keep_past=False)

    try:
        supabase.table(Tables.PROFILES).delete().eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to delete user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    _forget_phones(row["name"])
    _revoke_whitelist(row)

    if row.get("allow_dm", True) and row.get("discord_id"):
        try:
            discord_bot.send_removed_dm(settings.discord_bot_token, row["discord_id"])
        except Exception as e:
            logger.warning("Failed to send removal DM to %s: %s", row.get("discord_id"), e)


@router.post(AdminRoutes.USERS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_users(
    body: BulkDeleteUsersRequest,
    background_tasks: BackgroundTasks,
    admin_name: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    failed = 0
    refused: list[str] = []
    for user_id in body.user_ids:
        try:
            current = supabase.table(Tables.PROFILES).select("name, discord_id, discord_username, email, allow_dm, aliases").eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to fetch user %s during bulk delete: %s", user_id, e)
            failed += 1
            continue
        if not current.data:
            continue
        row = current.data[0]
        if row.get("name") == admin_name:
            failed += 1  # never your own account
            continue
        if row.get("name"):
            try:
                _refuse_with_open_money(row)
            except HTTPException as e:
                refused.append(str(e.detail))
                continue
            _remove_user_from_all_events(row, background_tasks, keep_past=False)
        try:
            supabase.table(Tables.PROFILES).delete().eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to delete user %s during bulk delete: %s", user_id, e)
            failed += 1
            continue
        _forget_phones(row["name"])
        _revoke_whitelist(row)
        if row.get("allow_dm", True) and row.get("discord_id"):
            try:
                discord_bot.send_removed_dm(settings.discord_bot_token, row["discord_id"])
            except Exception as e:
                logger.warning("Failed to send removal DM to %s: %s", row.get("discord_id"), e)
    if refused:
        _send_now(background_tasks)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=" ".join(refused))
    _report_bulk_failures(failed, len(body.user_ids), background_tasks)


@router.post(AdminRoutes.USERS_BULK_DEACTIVATE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_deactivate_users(
    body: BulkDeactivateUsersRequest,
    background_tasks: BackgroundTasks,
    admin_name: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """The same as deactivating each member in their edit sheet: no more login, off every list, a message on Discord."""
    failed = 0
    for user_id in body.user_ids:
        try:
            current = supabase.table(Tables.PROFILES).select("name, discord_id, discord_username, is_active, allow_dm, aliases").eq("id", user_id).execute()
            if not current.data:
                continue
            row = current.data[0]
            if row.get("name") == admin_name:
                failed += 1  # an admin who deactivates themselves locks themselves out
                continue
            supabase.table(Tables.PROFILES).update({"is_active": False}).eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to deactivate user %s: %s", user_id, e)
            failed += 1
            continue
        forget_viewer(row["name"])
        if row.get("is_active") is not False:
            _after_deactivation(row, settings, background_tasks)
    _report_bulk_failures(failed, len(body.user_ids), background_tasks)


# ── Whitelist ──────────────────────────────────────────────────────────────────
# Who's allowed to create a profile on first login — by discord_id (Discord
# login) or by email (Google login). Checked in get_current_user before a new
# profile is auto-created; doesn't affect anyone who already has one.

@router.get(AdminRoutes.WHITELIST, response_model=list[WhitelistEntry])
def admin_list_whitelist(_: str = Depends(get_admin_user)) -> list[WhitelistEntry]:
    try:
        return (
            supabase.table(Tables.WHITELIST)
            .select("*")
            .order("created_at", desc=True)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to list whitelist: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.WHITELIST, response_model=WhitelistEntry, status_code=status.HTTP_201_CREATED)
def admin_create_whitelist_entry(body: CreateWhitelistEntryRequest, _: str = Depends(get_admin_user)) -> WhitelistEntry:
    try:
        resp = (
            supabase.table(Tables.WHITELIST)
            .insert({"discord_id": body.discord_id, "email": body.email, **({"viewer": True} if body.viewer else {})})
            .execute()
        )
        return resp.data[0]
    except Exception as e:
        msg = str(e)
        if "duplicate key" in msg or "already exists" in msg:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Deze persoon staat al op de lijst.")
        logger.error("Failed to create whitelist entry: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.WHITELIST_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_whitelist_entry(entry_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.WHITELIST).delete().eq("id", entry_id).execute()
    except Exception as e:
        logger.error("Failed to delete whitelist entry %s: %s", entry_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Parking spots (everybody's, to move or clear) ─────────────────────────────

@router.get(AdminRoutes.PARKING, response_model=list[ParkingSpot])
def admin_list_parking_spots(_: str = Depends(get_admin_user)) -> list[ParkingSpot]:
    try:
        return supabase.table(Tables.PARKING_SPOTS).select("*").order("created_at", desc=True).execute().data or []
    except Exception as e:
        logger.error("Failed to list all parking spots: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.PARKING_SPOT, response_model=ParkingSpot)
def admin_move_parking_spot(spot_id: str, body: MoveParkingSpotRequest, admin: str = Depends(get_admin_user)) -> ParkingSpot:
    try:
        res = (
            supabase.table(Tables.PARKING_SPOTS)
            .update({"lat": body.lat, "lng": body.lng, "placed_by": admin})
            .eq("id", spot_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to move parking spot %s: %s", spot_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parkeerplek niet gevonden.")
    return res.data[0]


@router.delete(AdminRoutes.PARKING_SPOT, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_parking_spot(spot_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.PARKING_SPOTS).delete().eq("id", spot_id).execute()
    except Exception as e:
        logger.error("Failed to delete parking spot %s: %s", spot_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Planning (where the admins put each car on the map) ───────────────────────

@router.get(AdminRoutes.PLAN_PINS, response_model=list[PlanPin])
def admin_list_plan_pins(_: str = Depends(get_admin_user)) -> list[PlanPin]:
    try:
        return supabase.table(Tables.RIDE_PLAN_PINS).select("ride_id, lat, lng").execute().data or []
    except Exception as e:
        logger.error("Failed to list planning pins: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.PLAN_PIN, response_model=PlanPin)
def admin_set_plan_pin(ride_id: str, body: SetPlanPinRequest, _: str = Depends(get_admin_user)) -> PlanPin:
    try:
        if not supabase.table(Tables.RIDES).select("id").eq("id", ride_id).execute().data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")
        row = {"ride_id": ride_id, "lat": body.lat, "lng": body.lng, "updated_at": "now()"}
        supabase.table(Tables.RIDE_PLAN_PINS).upsert(row, on_conflict="ride_id").execute()
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to set the planning pin of ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return PlanPin(ride_id=ride_id, lat=body.lat, lng=body.lng)


@router.delete(AdminRoutes.PLAN_PIN, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_plan_pin(ride_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.RIDE_PLAN_PINS).delete().eq("ride_id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to remove the planning pin of ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _without(name: str):
    """For `update_list`: the list as it is at that moment, minus this name."""
    return lambda names, _row: [n for n in names if n != name] if name in names else None


def _row_before(table: str, row_id: str) -> dict:
    """A ride or activity as it is before a change, to tell its people what is different. Not being able to read it is
    no reason to refuse the change; then nobody is told."""
    try:
        rows = supabase.table(table).select("*").eq("id", row_id).execute().data
        return rows[0] if rows else {}
    except Exception as e:
        logger.warning("Could not read %s %s before changing it: %s", table, row_id, e)
        return {}


# ── Rides ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.RIDES, response_model=list[Ride])
def admin_list_rides(_: str = Depends(get_admin_user)) -> list[Ride]:
    try:
        return supabase.table(Tables.RIDES).select("*").order("departure_time").execute().data
    except Exception as e:
        logger.error("Failed to list rides: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.RIDES, response_model=Ride, status_code=status.HTTP_201_CREATED)
def admin_create_ride(
    body: CreateRideRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> Ride:
    new_ride = body.model_dump()
    new_ride["passengers"] = [body.driver] if body.vehicle_type == "Car" else []
    new_ride["restaurant_drivers"] = []
    try:
        resp = supabase.table(Tables.RIDES).insert(new_ride).execute()
    except Exception as e:
        logger.error("Failed to create ride: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    background_tasks.add_task(_notify_ride_created, settings, body, body.driver, resp.data[0]["id"])
    return resp.data[0]


@router.put(AdminRoutes.RIDE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_ride(
    ride_id: str,
    body: AdminUpdateRideRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
) -> None:
    updates = build_updates(body, nullable_fields={"linked_event_id", "end_location"})
    if not updates:
        return
    before = _row_before(Tables.RIDES, ride_id)
    # A time an admin picks for a car without one makes it known (23:59 is the stand-in it had).
    if "departure_time" in updates and not str(updates["departure_time"]).endswith("23:59"):
        if before.get("time_known") is False:
            updates["time_known"] = True
        # A new departure time gets its own reminder.
        if before.get("reminded_at"):
            old = str(before.get("departure_time") or "").replace(" ", "T")[:16]
            if old != str(updates["departure_time"]).replace(" ", "T")[:16]:
                updates["reminded_at"] = None
    try:
        resp = supabase.table(Tables.RIDES).update(updates).eq("id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to update ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")
    background_tasks.add_task(change_messages.ride_changed, before, dict(updates), admin)


@router.delete(AdminRoutes.RIDE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_ride(ride_id: str, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    try:
        gone = supabase.table(Tables.RIDES).delete().eq("id", ride_id).execute().data
    except Exception as e:
        logger.error("Failed to delete ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if gone:
        background_tasks.add_task(change_messages.ride_deleted, gone[0], admin)


@router.post(AdminRoutes.RIDES_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_rides(body: BulkDeleteRidesRequest, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    failed = 0
    for ride_id in body.ride_ids:
        try:
            before = _row_before(Tables.RIDES, ride_id)
            supabase.table(Tables.RIDES).delete().eq("id", ride_id).execute()
            background_tasks.add_task(change_messages.ride_deleted, before, admin)
        except Exception as e:
            logger.error("Failed to delete ride %s during bulk delete: %s", ride_id, e)
            failed += 1
    _report_bulk_failures(failed, len(body.ride_ids), background_tasks)


@router.delete(AdminRoutes.RIDE_PASSENGER, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_passenger(
    ride_id: str, passenger: str, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user),
) -> None:
    ride, _now = update_list(Tables.RIDES, ride_id, "passengers", _without(passenger), select="*", not_found="Rit niet gevonden.")
    if passenger in (ride.get("passengers") or []):
        background_tasks.add_task(change_messages.ride_seat_lost, ride, [passenger], admin)
        background_tasks.add_task(change_messages.ride_left, ride, [passenger], admin)


# ── Meals ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.MEALS, response_model=list[Meal])
def admin_list_meals(_: str = Depends(get_admin_user)) -> list[Meal]:
    try:
        return list_meals_with_category()
    except Exception as e:
        logger.error("Failed to list meals: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.MEALS, response_model=Meal, status_code=status.HTTP_201_CREATED)
async def admin_create_meal(body: AdminCreateMealRequest, _: str = Depends(get_admin_user)) -> Meal:
    meal_data = body.model_dump()
    meal_data["participants"] = []
    if meal_data.get("category_id"):
        await run_in_threadpool(require_category, meal_data["category_id"])
    else:
        default_id = await run_in_threadpool(default_category_id)
        if default_id:
            meal_data["category_id"] = default_id
        else:
            meal_data.pop("category_id", None)
    coords = await resolve_location(meal_data.get("location"), meal_data.get("maps_url"))
    if coords:
        meal_data["location_lat"], meal_data["location_lng"] = coords
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.MEALS).insert(meal_data).execute())
        return resp.data[0]
    except Exception as e:
        logger.error("Failed to create meal: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.MEAL_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
async def admin_update_meal(
    meal_id: str,
    body: AdminUpdateMealRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
) -> None:
    updates = build_updates(body, nullable_fields={
        "linked_event_id", "website", "menu_url", "maps_url", "description",
        "dietary_options", "parking_info", "extra_notes",
    })
    if not updates:
        return
    if updates.get("category_id"):
        await run_in_threadpool(require_category, updates["category_id"])
    before = await run_in_threadpool(_row_before, Tables.MEALS, meal_id)
    await _resolve_update_coords(Tables.MEALS, meal_id, updates, "location", "maps_url")
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.MEALS).update(updates).eq("id", meal_id).execute())
    except Exception as e:
        logger.error("Failed to update meal %s: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Maaltijd niet gevonden.")
    await run_in_threadpool(move_activity_cars, before, updates)
    background_tasks.add_task(change_messages.activity_changed, before, dict(updates), admin)


def _delete_meal(meal_id: str) -> None:
    """The ride to a restaurant only exists for its meal (the foreign key would just blank the link and leave
    a ride nobody can place, with people still in its cars), so it goes first, as in the member's own delete."""
    supabase.table(Tables.RIDES).delete().eq("direction", "Restaurant").eq("linked_meal_id", meal_id).execute()
    supabase.table(Tables.MEALS).delete().eq("id", meal_id).execute()


@router.delete(AdminRoutes.MEAL_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_meal(meal_id: str, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    before = _row_before(Tables.MEALS, meal_id)
    try:
        _delete_meal(meal_id)
    except Exception as e:
        logger.error("Failed to delete meal %s: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    background_tasks.add_task(change_messages.activity_deleted, before, admin)


@router.post(AdminRoutes.MEALS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_meals(body: BulkDeleteMealsRequest, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    failed = 0
    for meal_id in body.meal_ids:
        try:
            before = _row_before(Tables.MEALS, meal_id)
            _delete_meal(meal_id)
            background_tasks.add_task(change_messages.activity_deleted, before, admin)
        except Exception as e:
            logger.error("Failed to delete meal %s during bulk delete: %s", meal_id, e)
            failed += 1
    _report_bulk_failures(failed, len(body.meal_ids), background_tasks)


@router.delete(AdminRoutes.MEAL_PARTICIPANT, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_meal_participant(
    meal_id: str, participant: str, _: str = Depends(get_admin_user)
) -> None:
    update_list(Tables.MEALS, meal_id, "participants", _without(participant), not_found="Activiteit niet gevonden.")


# ── Expenses ───────────────────────────────────────────────────────────────────

@router.put(AdminRoutes.EXPENSE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_expense(
    expense_id: str,
    body: AdminUpdateExpenseRequest,
    _: str = Depends(get_admin_user),
) -> None:
    updates = build_updates(body, nullable_fields={"linked_event_id"})
    if not updates:
        return
    try:
        resp = supabase.table(Tables.EXPENSES).update(updates).eq("id", expense_id).execute()
    except Exception as e:
        logger.error("Failed to update expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uitgave niet gevonden.")


@router.put(AdminRoutes.EXPENSE_ITEM, status_code=status.HTTP_204_NO_CONTENT)
def admin_assign_receipt_item(expense_id: str, item_id: str, body: AssignItemRequest, _: str = Depends(get_admin_user)) -> None:
    """Who had this line of the receipt, chosen for them."""
    if body.participant:
        try:
            known = supabase.table(Tables.PROFILES).select("name").eq("name", body.participant).execute().data
        except Exception as e:
            logger.error("Failed to look up %s: %s", body.participant, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
        if not known:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    assign_receipt_item(expense_id, item_id, body.participant)


@router.delete(AdminRoutes.EXPENSE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_expense(expense_id: str, _: str = Depends(get_admin_user)) -> None:
    """Admin override of the user-facing delete — bypasses the "only the payer
    can delete" restriction so admins can clean up any transaction."""
    if expense_in_open_settlement(expense_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze uitgave zit in een lopende afrekening. Rond die eerst af of trek hem in.",
        )
    try:
        supabase.table(Tables.EXPENSES).delete().eq("id", expense_id).execute()
    except Exception as e:
        logger.error("Failed to delete expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.EXPENSE_SHARE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_set_share_status(
    share_id: str,
    body: AdminSetShareStatusRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """Lets an admin directly set a share's status (including reverting it),
    unlike the user-facing claim/confirm endpoints which only move forward
    one step at a time."""
    if share_in_open_settlement(share_id):
        if body.status == "confirmed":
            confirm_settlement_of_share(share_id, background_tasks, settings)
            return
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dit aandeel zit in een lopende afrekening. Bevestig of trek die in onder Afrekenen.",
        )
    now = datetime.now(UTC).isoformat()
    updates: dict = {"status": body.status}
    if body.status == "pending":
        updates["claimed_at"] = None
        updates["confirmed_at"] = None
    elif body.status == "claimed":
        updates["claimed_at"] = now
        updates["confirmed_at"] = None
    elif body.status == "confirmed":
        updates["confirmed_at"] = now
        try:
            existing = (
                supabase.table(Tables.EXPENSE_SHARES).select("claimed_at").eq("id", share_id).single().execute()
            )
            if existing.data and not existing.data.get("claimed_at"):
                updates["claimed_at"] = now
        except Exception as e:
            logger.warning("Could not read claimed_at, leaving it as it was: %s", e)

    try:
        resp = supabase.table(Tables.EXPENSE_SHARES).update(updates).eq("id", share_id).execute()
    except Exception as e:
        logger.error("Failed to set status for expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aandeel niet gevonden.")


# ── Events ─────────────────────────────────────────────────────────────────────
# One `events` row per trip/convention (e.g. "DoKomi 2027") owning every
# shared field; one `event_days` row per day of that trip owning only the
# date, whether there's a con happening that day, and RSVP.

@router.get(AdminRoutes.EVENTS, response_model=list[Event])
def admin_list_events(_: str = Depends(get_admin_user)) -> list[Event]:
    try:
        return supabase.table(Tables.EVENTS).select("*").order("event_name").execute().data
    except Exception as e:
        logger.error("Failed to list events: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.get(AdminRoutes.EVENT_DAYS_ALL, response_model=list[EventDay])
def admin_list_event_days(_: str = Depends(get_admin_user)) -> list[EventDay]:
    """Every day across every event — the admin page joins this with
    admin_list_events client-side to render each event's days."""
    try:
        return supabase.table(Tables.EVENT_DAYS).select("*").order("date").execute().data
    except Exception as e:
        logger.error("Failed to list event days: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _linked_to(day_ids: list[str]) -> str:
    """What still hangs on these days, as "2 ritten, 1 foto"; empty when nothing does."""
    if not day_ids:
        return ""
    found = [
        (len(supabase.table(table).select("id").in_("linked_event_id", day_ids).execute().data or []), one, many)
        for table, one, many in (
            (Tables.RIDES, "rit", "ritten"), (Tables.MEALS, "activiteit", "activiteiten"), (Tables.EXPENSES, "uitgave", "uitgaven"),
        )
    ]
    # The database would throw these away together with the day.
    found.append((len(supabase.table(Tables.STORY_PHOTOS).select("id").in_("event_day_id", day_ids).execute().data or []), "foto", "foto's"))
    return ", ".join(f"{n} {one if n == 1 else many}" for n, one, many in found if n)


def _delete_event(event_id: str, admin: str, background_tasks: BackgroundTasks) -> None:
    """The same rule as for one day: not while rides, activities or expenses hang on it, as they would stay behind on no
    event at all. Who signed up for something still to come hears that it is off."""
    days = _event_days(event_id)
    event = (supabase.table(Tables.EVENTS).select("event_name").eq("id", event_id).execute().data or [{}])[0]
    linked = _linked_to([d["id"] for d in days])
    if linked:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{event.get('event_name') or 'Dit evenement'} heeft nog {linked}. Verwijder die eerst.",
        )
    supabase.table(Tables.EVENTS).delete().eq("id", event_id).execute()
    names = list(dict.fromkeys(n for d in days for n in d.get("participants") or []))
    last = max((when.isoformat() for d in days if (when := parse_day(d["date"]))), default="")
    if names and last:
        background_tasks.add_task(change_messages.event_deleted, event.get("event_name") or "", names, last, admin)


@router.post(AdminRoutes.EVENTS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_events(
    body: BulkDeleteEventsRequest, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user),
) -> None:
    """Deletes each event and, via ON DELETE CASCADE, every one of its days. What cannot go is named, the rest does go."""
    failed = 0
    refused: list[str] = []
    for event_id in body.event_ids:
        try:
            _delete_event(event_id, admin, background_tasks)
        except HTTPException as e:
            refused.append(str(e.detail))
        except Exception as e:
            logger.error("Failed to delete event %s during bulk delete: %s", event_id, e)
            failed += 1
    if refused:
        _send_now(background_tasks)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=" ".join(refused))
    _report_bulk_failures(failed, len(body.event_ids), background_tasks)


@router.post(AdminRoutes.EVENTS_BULK_SET_GROUP, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_set_event_group(body: BulkSetEventGroupRequest, _: str = Depends(get_admin_user)) -> None:
    """Assign or clear the event_group_id filter label on multiple events."""
    failed = 0
    for event_id in body.event_ids:
        try:
            supabase.table(Tables.EVENTS).update({"event_group_id": body.group_id}).eq("id", event_id).execute()
        except Exception as e:
            logger.error("Failed to set event_group_id for event %s: %s", event_id, e)
            failed += 1
    _report_bulk_failures(failed, len(body.event_ids))


@router.post(AdminRoutes.EVENTS, response_model=Event, status_code=status.HTTP_201_CREATED)
async def admin_create_event(body: AdminCreateEventRequest, _: str = Depends(get_admin_user)) -> Event:
    """Creates the parent event only — add its days separately via
    admin_create_event_day, which fires the "event created" Discord DM once
    the first day is added (there's no date to announce before that)."""
    event_data = {k: v for k, v in body.model_dump().items() if v is not None and v != ""}
    event_data.setdefault("is_hotel", False)
    coords = await resolve_location(event_data.get("location"), event_data.get("location_maps_url"))
    if coords:
        event_data["location_lat"], event_data["location_lng"] = coords
    coords = await resolve_location(event_data.get("hotel_location"), event_data.get("hotel_location_maps_url"))
    if coords:
        event_data["hotel_location_lat"], event_data["hotel_location_lng"] = coords
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.EVENTS).insert(event_data).execute())
    except Exception as e:
        logger.error("Failed to create event: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return resp.data[0]


def _moment(value: str | None) -> datetime | None:
    """A sale time to compare: "2027-01-10T10:00" is the same one as with seconds, or with its offset."""
    if not value:
        return None
    try:
        when = datetime.fromisoformat(value)
    except ValueError:
        return None
    return when.replace(tzinfo=ZoneInfo("Europe/Amsterdam")) if when.tzinfo is None else when


@router.put(AdminRoutes.EVENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
async def admin_update_event(event_id: str, body: AdminUpdateEventRequest, _: str = Depends(get_admin_user)) -> None:
    updates = build_updates(body, nullable_fields={
        "event_group_id", "event_type", "hotel_location", "hotel_location_maps_url", "hotel_info", "hotel_booking_name",
        "image_url", "description", "location", "location_maps_url", "website", "ticket_url",
        "ticket_sale_start", "locker_info", "parking_info", "special_instructions", "what_to_bring",
    })
    if not updates:
        return
    if "ticket_sale_start" in updates:
        # A corrected sale time must be announced again; the old "already sent" marks no longer apply. The form always
        # sends the time along, so only when it really is another one.
        before = await run_in_threadpool(_row_before, Tables.EVENTS, event_id)
        if not before or _moment(before.get("ticket_sale_start")) != _moment(updates["ticket_sale_start"]):
            updates["ticket_reminders_sent"] = []
    await _resolve_update_coords(Tables.EVENTS, event_id, updates, "location", "location_maps_url")
    await _resolve_update_coords(Tables.EVENTS, event_id, updates, "hotel_location", "hotel_location_maps_url")
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.EVENTS).update(updates).eq("id", event_id).execute())
    except Exception as e:
        logger.error("Failed to update event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")


@router.delete(AdminRoutes.EVENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event(event_id: str, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    try:
        _delete_event(event_id, admin, background_tasks)
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to delete event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Event Days ─────────────────────────────────────────────────────────────────

@router.post(AdminRoutes.EVENT_DAYS, response_model=EventDay, status_code=status.HTTP_201_CREATED)
def admin_create_event_day(
    event_id: str,
    body: CreateEventDayRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> EventDay:
    try:
        event_resp = supabase.table(Tables.EVENTS).select("event_name, location").eq("id", event_id).execute()
    except Exception as e:
        logger.error("Failed to fetch event %s for new day: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not event_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")

    try:
        existing_days = supabase.table(Tables.EVENT_DAYS).select("id, date, has_con, participants").eq("event_id", event_id).execute().data
        if any(str(parse_day(d["date"])) == body.date for d in existing_days):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Dit evenement heeft deze dag al.")
        resp = supabase.table(Tables.EVENT_DAYS).insert({
            "event_id": event_id,
            "date": body.date,
            "has_con": body.has_con,
        }).execute()
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to create day for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    _rearm_if_moved(event_id, existing_days)
    if len(existing_days) == 1:
        # From now on the trip goes by the event's id.
        rename_trip(existing_days[0]["id"], event_id)
    going = list(dict.fromkeys(n for d in existing_days for n in d.get("participants") or []))
    if going:
        background_tasks.add_task(
            change_messages.event_day_added, event_resp.data[0]["event_name"], going, body.date, event_id, admin,
        )
    if not existing_days:
        # First day added to a brand-new event — this is the moment there's
        # actually a date to announce, so the "event created" DM fires here
        # instead of at admin_create_event.
        event = event_resp.data[0]
        background_tasks.add_task(
            notification_service.broadcast_category_dm,
            settings.discord_bot_token,
            notification_service.NotificationCategory.EVENT_CREATED,
            M.DM_EVENT_CREATED.format(
                event_name=discord_bot.escape_markdown(event["event_name"]),
                date=body.date,
                location_line=f"\n📍 {discord_bot.escape_markdown(event['location'])}" if event.get("location") else "",
            ),
        )

    return resp.data[0]


def _rearm_event_reminders(event_id: str | None) -> None:
    """The countdown notices are marked as sent per event; when its first day moves they are due again."""
    if not event_id:
        return
    try:
        supabase.table(Tables.EVENTS).update({"reminders_sent": []}).eq("id", event_id).execute()
    except Exception as e:
        logger.warning("Could not re-arm the reminders of event %s: %s", event_id, e)


def _rearm_if_moved(event_id: str | None, before: list[dict]) -> None:
    """Only when the date it counts down to is another one: a day added at the end must not send "nog 7 dagen" again."""
    if not event_id:
        return
    try:
        now = supabase.table(Tables.EVENT_DAYS).select("id, date, has_con").eq("event_id", event_id).execute().data or []
    except Exception as e:
        logger.warning("Could not read the days of event %s for its reminders: %s", event_id, e)
        return
    if countdown_date(now) != countdown_date(before):
        _rearm_event_reminders(event_id)


def _event_days(event_id: str) -> list[dict]:
    return supabase.table(Tables.EVENT_DAYS).select("*").eq("event_id", event_id).execute().data or []


def _move(event_id: str, moves: dict[str, date], admin: str, background_tasks: BackgroundTasks) -> None:
    """Days to another date, with what is on them, and tell who signed up."""
    try:
        days = _event_days(event_id)
        after = [moves.get(d["id"]) or parse_day(d["date"]) for d in days]
        if len(set(after)) < len(after):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Dit evenement heeft al een dag op die datum.")
        move_days(days, moves, parse_day)
        event = supabase.table(Tables.EVENTS).select("event_name").eq("id", event_id).execute().data or [{}]
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to move days of event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Verplaatsen is niet gelukt. Er is niets veranderd. Probeer het opnieuw.")
    _rearm_if_moved(event_id, days)
    moved = [d for d in days if d["id"] in moves and moves[d["id"]] != parse_day(d["date"])]
    if moved:
        names = list(dict.fromkeys(n for d in moved for n in d.get("participants") or []))
        first = min(moves[d["id"]] for d in moved).isoformat()
        background_tasks.add_task(
            change_messages.event_moved, event[0], names, first, event_id if len(days) > 1 else days[0]["id"], admin,
        )


@router.post(AdminRoutes.EVENT_MOVE, status_code=status.HTTP_204_NO_CONTENT)
def admin_move_event(
    event_id: str, body: MoveEventRequest, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user),
) -> None:
    """The whole event to another first date; the other days keep their distance to it."""
    try:
        days = {d["id"]: parse_day(d["date"]) for d in _event_days(event_id)}
    except Exception as e:
        logger.error("Failed to read the days of event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    known = [d for d in days.values() if d]
    if not known or len(known) < len(days):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dit evenement heeft geen dagen om te verplaatsen.")
    by = body.first_date - min(known)
    if by:
        _move(event_id, {i: d + by for i, d in days.items() if d}, admin, background_tasks)


@router.put(AdminRoutes.EVENT_DAY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_event_day(
    day_id: str,
    body: UpdateEventDayRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
) -> None:
    updates = build_updates(body)
    if not updates:
        return
    try:
        day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", day_id).execute().data
        before = _event_days(day[0]["event_id"]) if day else []
    except Exception as e:
        logger.error("Failed to read day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not day:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dag niet gevonden.")
    # Another date takes along what is on the day.
    new_date = updates.pop("date", None)
    if new_date:
        try:
            target = date.fromisoformat(new_date)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deze datum bestaat niet.")
        _move(day[0]["event_id"], {day_id: target}, admin, background_tasks)
    if not updates:
        return
    try:
        resp = supabase.table(Tables.EVENT_DAYS).update(updates).eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to update day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dag niet gevonden.")
    _rearm_if_moved(day[0]["event_id"], before)


@router.delete(AdminRoutes.EVENT_DAY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event_day(day_id: str, background_tasks: BackgroundTasks, admin: str = Depends(get_admin_user)) -> None:
    try:
        linked = _linked_to([day_id])
        if linked:
            # Deleting would silently unlink them, leaving rides and bills that belong to no day.
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Deze dag heeft nog {linked}. Verplaats of verwijder die eerst.",
            )
        day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", day_id).execute().data
        before = _event_days(day[0]["event_id"]) if day else []
        supabase.table(Tables.EVENT_DAYS).delete().eq("id", day_id).execute()
        if day:
            _rearm_if_moved(day[0]["event_id"], before)
            left = [d["id"] for d in before if d["id"] != day_id]
            if len(left) == 1:
                # One day left: the trip goes by that day's id again.
                rename_trip(day[0]["event_id"], left[0])
            gone = next((d for d in before if d["id"] == day_id), None)
            when = parse_day(gone["date"]) if gone else None
            if when and gone.get("participants"):
                event = supabase.table(Tables.EVENTS).select("event_name").eq("id", day[0]["event_id"]).execute().data or [{}]
                background_tasks.add_task(
                    change_messages.event_day_gone, event[0].get("event_name") or "", gone["participants"], when.isoformat(), admin,
                )
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to delete day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.EVENT_DAY_PARTICIPANT, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_event_participant(
    day_id: str, participant: str, _: str = Depends(get_admin_user)
) -> None:
    update_list(Tables.EVENT_DAYS, day_id, "participants", _without(participant), not_found="Dag niet gevonden.")


@router.post(AdminRoutes.EVENT_DAY_BULK_RSVP, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_rsvp_event(day_id: str, body: BulkRsvpRequest, _: str = Depends(get_admin_user)) -> None:
    update_list(
        Tables.EVENT_DAYS, day_id, "participants",
        lambda names, _row: list(dict.fromkeys([*names, *body.user_names])), not_found="Dag niet gevonden.",
    )


# ── Hotel Rooms (admin) ──────────────────────────────────────────────────────────
# event_id here is an event_days id, same as the user-facing hotel-rooms
# page already sends — _hotel_group_key resolves it to the real parent.
# Editing a room is not here: any member may (`update_hotel_room` in routers/calendar.py).

@router.get(AdminRoutes.EVENT_HOTEL_ROOMS, response_model=list[HotelRoom])
def admin_list_hotel_rooms(event_id: str, _: str = Depends(get_admin_user)) -> list[HotelRoom]:
    group_key, _ = _hotel_group_key(event_id)
    try:
        return supabase.table(Tables.HOTEL_ROOMS).select("*").eq("event_id", group_key).order("room_number").execute().data
    except Exception as e:
        logger.error("Failed to list hotel rooms for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.EVENT_HOTEL_ROOM, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_hotel_room(
    event_id: str,
    room_id: str,
    _: str = Depends(get_admin_user),
) -> None:
    try:
        supabase.table(Tables.HOTEL_ROOMS).delete().eq("id", room_id).execute()
    except Exception as e:
        logger.error("Failed to delete hotel room %s: %s", room_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Meal categories ─────────────────────────────────────────────────────────────

@router.get(AdminRoutes.MEAL_CATEGORIES, response_model=list[MealCategory])
def admin_list_meal_categories(_: str = Depends(get_admin_user)) -> list[MealCategory]:
    try:
        return supabase.table(Tables.MEAL_CATEGORIES).select("*").order("sort_order").order("name").execute().data
    except Exception as e:
        logger.error("Failed to list meal categories: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.MEAL_CATEGORIES, response_model=MealCategory, status_code=status.HTTP_201_CREATED)
def admin_create_meal_category(body: CreateMealCategoryRequest, _: str = Depends(get_admin_user)) -> MealCategory:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geef de categorie een naam.")
    try:
        existing = supabase.table(Tables.MEAL_CATEGORIES).select("name, sort_order").execute().data
    except Exception as e:
        logger.error("Failed to read meal categories before creating %s: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if any(r["name"].lower() == name.lower() for r in existing):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Er is al een categorie met de naam {name}.")
    row = {**body.model_dump(), "name": name, "sort_order": max((r["sort_order"] for r in existing), default=-1) + 1}
    try:
        resp = supabase.table(Tables.MEAL_CATEGORIES).insert(row).execute()
    except Exception as e:
        logger.error("Failed to create meal category %s: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return resp.data[0]


@router.put(AdminRoutes.MEAL_CATEGORY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_meal_category(category_id: str, body: UpdateMealCategoryRequest, _: str = Depends(get_admin_user)) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if "name" in updates:
        updates["name"] = updates["name"].strip()
        if not updates["name"]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geef de categorie een naam.")
    if not updates:
        return
    try:
        resp = supabase.table(Tables.MEAL_CATEGORIES).update(updates).eq("id", category_id).execute()
    except Exception as e:
        logger.error("Failed to update meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Er is al een categorie met die naam, of de database is niet bereikbaar.")
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Categorie niet gevonden.")


@router.delete(AdminRoutes.MEAL_CATEGORY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_meal_category(category_id: str, _: str = Depends(get_admin_user)) -> None:
    """Refused while items still use it: they would otherwise lose their kind."""
    try:
        in_use = supabase.table(Tables.MEALS).select("id").eq("category_id", category_id).execute().data
    except Exception as e:
        logger.error("Failed to check use of meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if in_use:
        n = len(in_use)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze categorie wordt nog door {n} {'activiteit' if n == 1 else 'activiteiten'} gebruikt. Zet die eerst in een andere categorie.",
        )
    try:
        supabase.table(Tables.MEAL_CATEGORIES).delete().eq("id", category_id).execute()
    except Exception as e:
        logger.error("Failed to delete meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Event groups ────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.EVENT_GROUPS, response_model=list[EventGroup])
def admin_list_event_groups(_: str = Depends(get_admin_user)) -> list[EventGroup]:
    try:
        return supabase.table(Tables.EVENT_GROUPS).select("*").order("name").execute().data
    except Exception as e:
        logger.error("Failed to list event groups: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENT_GROUPS, response_model=EventGroup, status_code=status.HTTP_201_CREATED)
def admin_create_event_group(body: CreateEventGroupRequest, _: str = Depends(get_admin_user)) -> EventGroup:
    try:
        resp = supabase.table(Tables.EVENT_GROUPS).insert({"name": body.name}).execute()
    except Exception as e:
        logger.error("Failed to create event group %s: %s", body.name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Kon groep niet aanmaken.")
    return resp.data[0]


def _delete_event_group(group_id: str) -> None:
    """Removes the group and clears it from the events that carried its name."""
    named = supabase.table(Tables.EVENT_GROUPS).select("name").eq("id", group_id).execute().data
    supabase.table(Tables.EVENT_GROUPS).delete().eq("id", group_id).execute()
    if named:
        supabase.table(Tables.EVENTS).update({"event_group_id": None}).eq("event_group_id", named[0]["name"]).execute()


@router.put(AdminRoutes.EVENT_GROUP_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_event_group(group_id: str, body: UpdateEventGroupRequest, _: str = Depends(get_admin_user)) -> None:
    try:
        old = supabase.table(Tables.EVENT_GROUPS).select("name").eq("id", group_id).execute().data
        resp = supabase.table(Tables.EVENT_GROUPS).update({"name": body.name}).eq("id", group_id).execute()
        if resp.data and old and old[0]["name"] != body.name:
            # Events store the group's name, not its id, so they follow the rename.
            supabase.table(Tables.EVENTS).update({"event_group_id": body.name}).eq("event_group_id", old[0]["name"]).execute()
    except Exception as e:
        logger.error("Failed to update event group %s: %s", group_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Groep niet gevonden.")


@router.delete(AdminRoutes.EVENT_GROUP_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event_group(group_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        _delete_event_group(group_id)
    except Exception as e:
        logger.error("Failed to delete event group %s: %s", group_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENT_GROUPS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_event_groups(body: BulkDeleteEventGroupsRequest, _: str = Depends(get_admin_user)) -> None:
    failed = 0
    for group_id in body.group_ids:
        try:
            _delete_event_group(group_id)
        except Exception as e:
            logger.error("Failed to delete event group %s during bulk delete: %s", group_id, e)
            failed += 1
    _report_bulk_failures(failed, len(body.group_ids))


# ── Badges ─────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.BADGES, response_model=list[Badge])
def admin_list_badges(_: str = Depends(get_admin_user)) -> list[Badge]:
    try:
        return supabase.table(Tables.BADGES).select("*").order("display_order").execute().data
    except Exception as e:
        logger.error("Failed to list badges: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.patch(AdminRoutes.BADGES_REORDER, status_code=status.HTTP_204_NO_CONTENT)
def admin_reorder_badges(body: list[BadgeOrderItem], _: str = Depends(get_admin_user)) -> None:
    for item in body:
        try:
            supabase.table(Tables.BADGES).update({"display_order": item.display_order}).eq("id", item.id).execute()
        except Exception as e:
            logger.error("Failed to reorder badge %s: %s", item.id, e)


@router.post(AdminRoutes.BADGES, response_model=Badge, status_code=status.HTTP_201_CREATED)
def admin_create_badge(body: CreateBadgeRequest, _: str = Depends(get_admin_user)) -> Badge:
    try:
        resp = supabase.table(Tables.BADGES).insert(body.model_dump()).execute()
        return resp.data[0]
    except Exception as e:
        logger.error("Failed to create badge: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.BADGE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_badge(
    badge_id: str, body: UpdateBadgeRequest, _: str = Depends(get_admin_user)
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return
    try:
        resp = supabase.table(Tables.BADGES).update(updates).eq("id", badge_id).execute()
    except Exception as e:
        logger.error("Failed to update badge %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge niet gevonden.")


@router.delete(AdminRoutes.BADGE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_badge(badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        users = supabase.table(Tables.PROFILES).select("id, badge_ids").execute().data
    except Exception as e:
        logger.error("Failed to fetch users for badge cleanup %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    for user in users:
        ids = user.get("badge_ids") or []
        if badge_id in ids:
            try:
                supabase.table(Tables.PROFILES).update(
                    {"badge_ids": [b for b in ids if b != badge_id]}
                ).eq("id", user["id"]).execute()
            except Exception as e:
                logger.error("Failed to remove badge %s from user %s: %s", badge_id, user["id"], e)

    try:
        supabase.table(Tables.BADGES).delete().eq("id", badge_id).execute()
    except Exception as e:
        logger.error("Failed to delete badge %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.USER_BADGE, status_code=status.HTTP_204_NO_CONTENT)
def admin_assign_badge(user_id: str, badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.PROFILES).select("badge_ids").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for badge assignment: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    ids: list[str] = resp.data[0].get("badge_ids") or []
    if badge_id not in ids:
        try:
            supabase.table(Tables.PROFILES).update({"badge_ids": ids + [badge_id]}).eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to assign badge %s to user %s: %s", badge_id, user_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.USER_BADGE, status_code=status.HTTP_204_NO_CONTENT)
def admin_unassign_badge(user_id: str, badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.PROFILES).select("badge_ids").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for badge removal: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    ids: list[str] = resp.data[0].get("badge_ids") or []
    try:
        supabase.table(Tables.PROFILES).update({"badge_ids": [b for b in ids if b != badge_id]}).eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to unassign badge %s from user %s: %s", badge_id, user_id, e)
