"""An admin reminds people of what they still have to arrange for an event: a personal message with only their points."""

from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app import messages as M
from app.config import Settings, get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.core.throttle import spend_message_budget
from app.dependencies import get_admin_user
from app.models.reminder import RemindRequest, RemindResult
from app.routes import AdminRoutes
from app.services import discord_bot, push_service
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

_NO_BOT = "Er is geen Discord-bot ingesteld op deze server (DISCORD_BOT_TOKEN), dus er gaan geen berichten uit."
_BAD_TOKEN = "Discord kent de bot niet: DISCORD_BOT_TOKEN op de server klopt niet (meer)."
_DISCORD_DOWN = "Discord nam de berichten niet aan. Probeer het over een paar minuten opnieuw."
# A few at a time: an admin waits for the answer, and Discord slows down who sends many at once.
_AT_ONCE = 4

_DB_ERROR = "Databasefout. Probeer het opnieuw."


def _event_with_people(trip_id: str) -> tuple[str, set[str]]:
    """The event's name and every name signed up for one of its days. A trip's id is its event's or its one day's."""
    try:
        event = supabase.table(Tables.EVENTS).select("id, event_name").eq("id", trip_id).execute().data
        if not event:
            day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", trip_id).execute().data
            event = supabase.table(Tables.EVENTS).select("id, event_name").eq("id", day[0]["event_id"]).execute().data if day else []
        days = supabase.table(Tables.EVENT_DAYS).select("participants").eq("event_id", event[0]["id"]).execute().data if event else []
    except Exception as e:
        logger.error("Reminder: could not read the event %s: %s", trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")
    return event[0]["event_name"], {name for d in days for name in (d.get("participants") or [])}


@router.post(AdminRoutes.TRIP_REMIND, response_model=RemindResult)
def remind_people(
    trip_id: str,
    body: RemindRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> RemindResult:
    event_name, signed_up = _event_with_people(trip_id)
    try:
        profiles = supabase.table(Tables.PROFILES).select(
            "id, name, discord_username, aliases, discord_id, is_active, allow_dm"
        ).execute().data or []
    except Exception as e:
        logger.error("Reminder: could not read the members: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    spend_message_budget(admin)

    base = (settings.app_url or "").rstrip("/")
    link_line = f"\n{base}/trips/{trip_id}" if base else ""
    by_name = {p["name"]: p for p in profiles}
    title = f"Nog regelen: {event_name}"
    people: list[tuple[dict, str]] = []  # profile, text
    unreachable: list[str] = []
    for person in {p.name: p for p in body.people}.values():
        profile = by_name.get(person.name)
        theirs = {profile["name"], profile.get("discord_username"), *(profile.get("aliases") or [])} if profile else set()
        # Only for people of this event: the list on the screen may be older than somebody's sign-off.
        if not profile or not theirs & signed_up or not profile.get("is_active", True):
            unreachable.append(person.name)
            continue
        people.append((profile, M.DM_OPEN_POINTS.format(
            event_name=escape_markdown(event_name),
            points="\n".join(f"• {M.OPEN_POINTS[i]}" for i in dict.fromkeys(person.items)),
            link_line=link_line,
        )))

    def push(profile: dict, content: str) -> int:
        return push_service.send_push(settings, [profile["name"]], title, push_service.headline(content, title), f"/trips/{trip_id}")

    def deliver(entry: tuple[dict, str]) -> tuple[str, bool]:
        """What Discord said ("off" when it is not theirs to use), and whether the person has the message at all."""
        profile, content = entry
        outcome = "off"
        if profile.get("discord_id") and profile.get("allow_dm", True):
            outcome = discord_bot.deliver_dm(settings.discord_bot_token, profile["discord_id"], content) if settings.discord_bot_token else "no_bot"
        if outcome == "sent":
            # An extra, for who has both: nobody waits for it.
            background_tasks.add_task(push, profile, content)
            return outcome, True
        # Choosing push in the app switches Discord off, so for them this is the message: it has to count.
        return outcome, bool(push(profile, content))

    # Waited for, not in the background: "sent" has to mean that it was taken.
    with ThreadPoolExecutor(max_workers=_AT_ONCE) as pool:
        results = list(pool.map(deliver, people))
    sent = sum(reached for _, reached in results)
    missed = [(profile["name"], outcome) for (profile, _), (outcome, reached) in zip(people, results, strict=True) if not reached]
    off = {*unreachable, *(name for name, outcome in missed if outcome == "off")}
    unreachable = [name for name in dict.fromkeys(p.name for p in body.people) if name in off]
    outcomes = {outcome for outcome, _ in results}
    problem = None
    if "no_bot" in outcomes:
        problem = _NO_BOT
    elif "token" in outcomes:
        problem = _BAD_TOKEN
    elif sent == 0 and "failed" in outcomes:
        problem = _DISCORD_DOWN
    refused = [name for name, outcome in missed if outcome not in ("off", "no_bot")]
    return RemindResult(sent=sent, unreachable=unreachable, refused=refused, problem=problem)
