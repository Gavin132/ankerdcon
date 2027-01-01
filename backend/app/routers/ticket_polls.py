"""
Ticket vote ("Kaartverkoop"): which ticket does everybody want, and who bought them.

An admin opens a vote on a trip with the ticket options, members pick one (or "niet" / "weet ik nog niet"),
and an admin closes it by saying who bought the tickets, one buyer for the whole group. Nothing about money
is kept here: the buyer adds an expense in Financiën like for anything else.

A trip's id is its event's id when it has several days, else its one day's id; both are accepted and
resolved to the event, which the vote belongs to (one per trip).
"""
from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app import dependencies
from app import messages as M
from app.config import Settings, get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.dependencies import _own_names, _profile_exists, act_for_anyone, get_admin_user, get_current_user
from app.models.ticket_poll import (
    CastVoteRequest,
    CloseTicketPollRequest,
    EditTicketOptionsRequest,
    OpenTicketPollRequest,
    SetTicketMarkRequest,
    TicketMark,
    TicketPoll,
    TicketsBoughtRequest,
    TicketVote,
)
from app.routes import TicketPollRoutes
from app.services import change_messages, notification_service
from app.services.discord_bot import escape_markdown
from app.services.discord_polls import event_title, post_poll, refresh_poll
from app.services.notification_service import NotificationCategory

logger = get_logger(__name__)
router = APIRouter(prefix=TicketPollRoutes.PREFIX, tags=["ticket-polls"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_NO_EVENT = "Evenement niet gevonden."
_NO_POLL = "Er is geen ticket poll voor dit evenement."
_CLOSED = "De tickets zijn al gekocht. Je kunt niet meer stemmen."
_NOT_OPEN = "De ticket poll is gesloten. Moet je keuze nog anders, vraag het een beheerder."
_POLL_CHANGED = "De poll is net veranderd. Ververs de pagina."
_BAD_CHOICE = "Dat ticket staat niet in de poll. Kies een ticket uit de lijst."
# Besides the ticket options, a member can say they do not know yet. Somebody who is not going just does not vote.
_UNSURE = "unsure"


def _db_error(what: str, e: Exception) -> HTTPException:
    logger.error("Ticket vote: %s: %s", what, e)
    return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _event_id(trip_id: str) -> str:
    """The event a trip id belongs to: the id itself when it is an event, else the event of that day."""
    try:
        if supabase.table(Tables.EVENTS).select("id").eq("id", trip_id).execute().data:
            return trip_id
        day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", trip_id).execute().data
    except Exception as e:
        raise _db_error(f"resolve trip {trip_id}", e)
    if not day:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=_NO_EVENT)
    return day[0]["event_id"]


def _poll_row(event_id: str) -> dict[str, Any] | None:
    try:
        rows = supabase.table(Tables.TICKET_POLLS).select("*").eq("event_id", event_id).execute().data
    except Exception as e:
        raise _db_error(f"read the poll of {event_id}", e)
    return rows[0] if rows else None


def _view(poll: dict[str, Any]) -> TicketPoll:
    try:
        votes = supabase.table(Tables.TICKET_VOTES).select("voter, choice").eq("poll_id", poll["id"]).execute().data or []
    except Exception as e:
        raise _db_error(f"read the votes of {poll['id']}", e)
    return TicketPoll(
        id=poll["id"],
        event_id=poll["event_id"],
        status=poll["status"],
        options=poll.get("options") or [],
        votes=[TicketVote(**v) for v in votes],
        buyer=poll.get("buyer"),
        chosen_option=poll.get("chosen_option"),
    )


def _open_poll(trip_id: str) -> dict[str, Any]:
    poll = _poll_row(_event_id(trip_id))
    if not poll:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=_NO_POLL)
    return poll


def _must_accept_votes(poll: dict[str, Any], current_user: str) -> None:
    """Once bought it is over for everybody; closed, only an admin still corrects a choice."""
    if poll["status"] == "bought":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_CLOSED)
    if poll["status"] != "open" and not dependencies._is_admin(current_user):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_NOT_OPEN)


def vote_came_too_late(poll_id: str, voter: str, choice: str, by_admin: bool = False) -> bool:
    """Looks again after the vote was written: an admin can close the poll or take the ticket away in between. Then the
    vote goes again. A failed look leaves it: the poll was open a moment ago."""
    try:
        now = supabase.table(Tables.TICKET_POLLS).select("status, options").eq("id", poll_id).execute().data
        if now:
            open_to = ("open", "closed") if by_admin else ("open",)
            if now[0]["status"] in open_to and choice in {o["id"] for o in now[0].get("options") or []} | {_UNSURE}:
                return False
        supabase.table(Tables.TICKET_VOTES).delete().eq("poll_id", poll_id).eq("voter", voter).eq("choice", choice).execute()
    except Exception as e:
        logger.error("Ticket vote: could not check the vote of %s on %s again: %s", voter, poll_id, e)
        return False
    return True


def _tell_the_trip(background_tasks: BackgroundTasks, settings: Settings, event_id: str, content: str) -> None:
    """A DM or push to the people who asked for ticket votes, about this trip. Never fails the request."""
    try:
        days = supabase.table(Tables.EVENT_DAYS).select("id").eq("event_id", event_id).limit(1).execute().data
        trip_names = notification_service.trip_names_for_day(days[0]["id"] if days else None)
    except Exception as e:
        logger.warning("Ticket vote: could not work out who goes on %s: %s", event_id, e)
        trip_names = None
    background_tasks.add_task(
        notification_service.broadcast_category_dm,
        settings.discord_bot_token,
        NotificationCategory.TICKET_VOTE,
        content,
        trip_names=trip_names,
    )


def _event_name(event_id: str) -> str:
    return escape_markdown(event_title(event_id))


@router.get(TicketPollRoutes.TRIP, response_model=TicketPoll | None)
def get_ticket_poll(trip_id: str, current_user: str = Depends(get_current_user)) -> TicketPoll | None:
    poll = _poll_row(_event_id(trip_id))
    return _view(poll) if poll else None


@router.put(TicketPollRoutes.TRIP, response_model=TicketPoll, status_code=status.HTTP_201_CREATED)
def open_ticket_poll(
    trip_id: str,
    body: OpenTicketPollRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    admin: str = Depends(get_admin_user),
) -> TicketPoll:
    event_id = _event_id(trip_id)
    if _poll_row(event_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Er is al een ticket poll voor dit evenement. Verwijder die eerst om opnieuw te beginnen.",
        )
    options = [{"id": f"o{i + 1}", "label": o.label.strip(), "price": round(o.price, 2)} for i, o in enumerate(body.options)]
    if any(not o["label"] for o in options):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Elk ticket heeft een naam nodig.")
    try:
        row = supabase.table(Tables.TICKET_POLLS).insert({"event_id": event_id, "options": options}).execute().data[0]
    except Exception as e:
        raise _db_error(f"open a poll on {event_id}", e)
    _tell_the_trip(
        background_tasks, settings, event_id,
        M.DM_TICKET_VOTE_OPENED.format(
            event_name=_event_name(event_id),
            options=", ".join(escape_markdown(o["label"]) for o in options),
        ),
    )
    if settings.discord_bot_token and settings.discord_public_key and settings.discord_poll_channel_id:
        background_tasks.add_task(post_poll, settings.discord_bot_token, settings.discord_poll_channel_id, row)
    return _view(row)


@router.put(TicketPollRoutes.VOTE, status_code=status.HTTP_204_NO_CONTENT)
def cast_ticket_vote(
    trip_id: str,
    body: CastVoteRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    poll = _open_poll(trip_id)
    _must_accept_votes(poll, current_user)
    # Members ask around and fill the vote in for each other, so any member's name is accepted.
    voter = act_for_anyone(current_user, body.user_name, adding=True)
    if body.choice not in {o["id"] for o in poll.get("options") or []} | {_UNSURE}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_BAD_CHOICE)
    try:
        supabase.table(Tables.TICKET_VOTES).upsert(
            {"poll_id": poll["id"], "voter": voter, "choice": body.choice, "updated_at": "now()"},
            on_conflict="poll_id,voter",
        ).execute()
    except Exception as e:
        raise _db_error(f"save the vote of {voter}", e)
    if vote_came_too_late(poll["id"], voter, body.choice, dependencies._is_admin(current_user)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_POLL_CHANGED)
    background_tasks.add_task(refresh_poll, settings.discord_bot_token, poll["id"])


@router.delete(TicketPollRoutes.VOTE, status_code=status.HTTP_204_NO_CONTENT)
def withdraw_ticket_vote(
    trip_id: str,
    background_tasks: BackgroundTasks,
    user_name: str | None = None,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """Take a vote back, your own or (like casting one) somebody else's. Withdrawing none is not an error."""
    poll = _open_poll(trip_id)
    _must_accept_votes(poll, current_user)
    voter = act_for_anyone(current_user, user_name)
    try:
        supabase.table(Tables.TICKET_VOTES).delete().eq("poll_id", poll["id"]).eq("voter", voter).execute()
    except Exception as e:
        raise _db_error(f"withdraw the vote of {voter}", e)
    background_tasks.add_task(refresh_poll, settings.discord_bot_token, poll["id"])


@router.put(TicketPollRoutes.OPTIONS, response_model=TicketPoll)
def edit_ticket_options(
    trip_id: str,
    body: EditTicketOptionsRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    admin: str = Depends(get_admin_user),
) -> TicketPoll:
    """Change names and prices, add a ticket or take one away while people vote. Votes stay with their ticket; who
    picked one that is gone has no vote any more. Only who picked a ticket that changed gets a message."""
    poll = _open_poll(trip_id)
    if poll["status"] != "open":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_CLOSED if poll["status"] == "bought" else "De ticket poll is gesloten. Open hem eerst weer, dan kun je de tickets aanpassen.",
        )
    before = poll.get("options") or []
    kept = [o.id for o in body.options if o.id]
    if len(set(kept)) != len(kept) or not set(kept) <= {o["id"] for o in before}:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="De poll is net veranderd. Ververs de pagina.")
    # A new ticket never gets the number of one that was taken away: an old button in Discord would vote for it.
    options = [{"id": o.id or f"o{uuid4().hex[:8]}", "label": o.label.strip(), "price": round(o.price, 2)} for o in body.options]
    if any(not o["label"] for o in options):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Elk ticket heeft een naam nodig.")
    gone = [o["id"] for o in before if o["id"] not in kept]
    try:
        votes = supabase.table(Tables.TICKET_VOTES).select("voter, choice").eq("poll_id", poll["id"]).execute().data or []
        rows = supabase.table(Tables.TICKET_POLLS).update({"options": options}).eq("id", poll["id"]).eq("status", "open").execute().data
        if rows and gone:
            supabase.table(Tables.TICKET_VOTES).delete().eq("poll_id", poll["id"]).in_("choice", gone).execute()
    except Exception as e:
        raise _db_error(f"change the tickets of {poll['id']}", e)
    if not rows:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="De poll is net veranderd. Ververs de pagina.")
    background_tasks.add_task(refresh_poll, settings.discord_bot_token, poll["id"])
    background_tasks.add_task(
        change_messages.ticket_options_changed, event_title(poll["event_id"]), trip_id, before, options, votes, admin,
    )
    return _view(rows[0])


@router.put(TicketPollRoutes.CLOSED, response_model=TicketPoll)
def close_ticket_poll(
    trip_id: str,
    body: CloseTicketPollRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    admin: str = Depends(get_admin_user),
) -> TicketPoll:
    """Stop the voting while everybody can still look at it, or open it again. Nobody gets a message."""
    poll = _open_poll(trip_id)
    if poll["status"] == "bought":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_CLOSED)
    try:
        rows = (
            supabase.table(Tables.TICKET_POLLS)
            .update({"status": "closed" if body.closed else "open"})
            .eq("id", poll["id"])
            .eq("status", poll["status"])
            .execute()
            .data
        )
    except Exception as e:
        raise _db_error(f"close or open the poll {poll['id']} (has migration v2.61 run?)", e)
    if not rows:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="De poll is net veranderd. Ververs de pagina.")
    background_tasks.add_task(refresh_poll, settings.discord_bot_token, poll["id"])
    return _view(rows[0])


@router.post(TicketPollRoutes.BOUGHT, response_model=TicketPoll)
def tickets_bought(
    trip_id: str,
    body: TicketsBoughtRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    admin: str = Depends(get_admin_user),
) -> TicketPoll:
    poll = _open_poll(trip_id)
    if poll["status"] == "bought":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_CLOSED)
    option = next((o for o in poll.get("options") or [] if o["id"] == body.option_id), None)
    if option is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_BAD_CHOICE)
    if not _profile_exists(body.buyer):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Onbekend lid. Kies de koper uit de lijst.")
    try:
        row = (
            supabase.table(Tables.TICKET_POLLS)
            .update({"status": "bought", "buyer": body.buyer, "chosen_option": option["id"], "bought_at": "now()"})
            .eq("id", poll["id"])
            .execute()
            .data[0]
        )
    except Exception as e:
        raise _db_error(f"mark the tickets of {poll['id']} as bought", e)
    background_tasks.add_task(refresh_poll, settings.discord_bot_token, poll["id"])
    _tell_the_trip(
        background_tasks, settings, poll["event_id"],
        M.DM_TICKET_VOTE_BOUGHT.format(
            event_name=_event_name(poll["event_id"]),
            buyer=escape_markdown(body.buyer),
            option=escape_markdown(option["label"]),
        ),
    )
    return _view(row)


@router.delete(TicketPollRoutes.TRIP, status_code=status.HTTP_204_NO_CONTENT)
def delete_ticket_poll(trip_id: str, admin: str = Depends(get_admin_user)) -> None:
    poll = _poll_row(_event_id(trip_id))
    if not poll:
        return
    try:
        supabase.table(Tables.TICKET_POLLS).delete().eq("id", poll["id"]).execute()
    except Exception as e:
        raise _db_error(f"delete the poll {poll['id']}", e)


@router.get(TicketPollRoutes.MARKS, response_model=list[TicketMark])
def get_ticket_marks(trip_id: str, admin: str = Depends(get_admin_user)) -> list[TicketMark]:
    """Who an admin has marked by hand as having a ticket or not (admins only; it is their list)."""
    event_id = _event_id(trip_id)
    try:
        rows = supabase.table(Tables.TICKET_MARKS).select("user_name, has_ticket").eq("event_id", event_id).execute().data or []
    except Exception as e:
        # The migration may not have been run yet: an empty list is the honest answer then.
        logger.warning("Ticket marks: could not read %s: %s", event_id, e)
        return []
    return [TicketMark(**r) for r in rows]


@router.put(TicketPollRoutes.MARKS, status_code=status.HTTP_204_NO_CONTENT)
def set_ticket_mark(trip_id: str, body: SetTicketMarkRequest, admin: str = Depends(get_admin_user)) -> None:
    """Say by hand that somebody has a ticket (true), has none (false), or let the payment requests decide (null)."""
    event_id = _event_id(trip_id)
    name = body.user_name.strip()
    names = _own_names(name) | {name}
    try:
        if body.has_ticket is None:
            supabase.table(Tables.TICKET_MARKS).delete().eq("event_id", event_id).in_("user_name", list(names)).execute()
        else:
            # Marked before a rename: one mark per person, under the name of now.
            if names - {name}:
                supabase.table(Tables.TICKET_MARKS).delete().eq("event_id", event_id).in_("user_name", list(names - {name})).execute()
            supabase.table(Tables.TICKET_MARKS).upsert(
                {"event_id": event_id, "user_name": name, "has_ticket": body.has_ticket, "updated_at": "now()"},
                on_conflict="event_id,user_name",
            ).execute()
    except Exception as e:
        raise _db_error(f"mark {name} on {event_id}", e)
