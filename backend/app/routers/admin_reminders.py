"""An admin reminds people of what they still have to arrange for an event: a personal message with only their points."""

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
from app.services import notification_service
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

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
    sent = 0
    unreachable: list[str] = []
    for person in {p.name: p for p in body.people}.values():
        profile = by_name.get(person.name)
        theirs = {profile["name"], profile.get("discord_username"), *(profile.get("aliases") or [])} if profile else set()
        # Only for people of this event: the list on the screen may be older than somebody's sign-off.
        if not profile or not theirs & signed_up:
            unreachable.append(person.name)
            continue
        if not (profile.get("is_active", True) and profile.get("discord_id") and profile.get("allow_dm", True)):
            unreachable.append(person.name)
        else:
            sent += 1
        content = M.DM_OPEN_POINTS.format(
            event_name=escape_markdown(event_name),
            points="\n".join(f"• {M.OPEN_POINTS[i]}" for i in dict.fromkeys(person.items)),
            link_line=link_line,
        )
        # Also when Discord cannot reach them: a phone notification may still.
        background_tasks.add_task(
            notification_service.send_personal_dm, settings.discord_bot_token, profile["id"], content, f"Nog regelen: {event_name}",
        )
    return RemindResult(sent=sent, unreachable=unreachable)
