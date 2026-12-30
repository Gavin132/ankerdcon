"""
Meeting points on the day itself: "15:00 at the main entrance", with "ik kom" and "ik ben later".

Every member may set one and answers for themself; the one who set it, or an admin, can remove it. Like parking
spots they are kept per trip, under the id the frontend uses for the trip.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
import re
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app import messages as M
from app.config import Settings, get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.core.throttle import spend_message_budget
from app.dependencies import get_current_user, require_owner_or_admin
from app.models.meetings import AnswerMeetingRequest, CreateMeetingRequest, Meeting
from app.routes import MeetingRoutes
from app.services import discord_bot, notification_service
from app.services.notification_service import NotificationCategory

logger = get_logger(__name__)
router = APIRouter(prefix=MeetingRoutes.PREFIX, tags=["meetings"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_GONE = "Dit verzamelpunt bestaat niet meer."


def _unavailable(what: str, error: Exception) -> HTTPException:
    logger.error("Failed to %s (has migration v2.52 run?): %s", what, error)
    return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _get_or_404(trip_id: str, meeting_id: str) -> dict:
    try:
        rows = supabase.table(Tables.MEETING_POINTS).select("*").eq("id", meeting_id).eq("trip_id", trip_id).execute().data
    except Exception as e:
        raise _unavailable("read a meeting point", e)
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=_GONE)
    return rows[0]


@router.get(MeetingRoutes.BY_TRIP, response_model=list[Meeting])
def list_meetings(trip_id: str, _: str = Depends(get_current_user)) -> list[Meeting]:
    """Today's and later meeting points of a trip, the next one first."""
    today = datetime.now(ZoneInfo("Europe/Amsterdam")).strftime("%Y-%m-%d")
    try:
        meetings = supabase.table(Tables.MEETING_POINTS).select("*").eq("trip_id", trip_id).gte("meet_at", today).execute().data
        ids = [m["id"] for m in meetings]
        answers = (
            supabase.table(Tables.MEETING_ANSWERS).select("*").in_("meeting_id", ids).execute().data if ids else []
        )
    except Exception as e:
        raise _unavailable("list meeting points", e)
    return [
        {**m, "answers": [a for a in answers if a["meeting_id"] == m["id"]]}
        for m in sorted(meetings, key=lambda m: m["meet_at"])
    ]


def _on_day(meet_at: str, day: str) -> bool:
    """On the day itself, or in the night after it: "01:00" said in the evening is still that day out."""
    if meet_at[:10] == day:
        return True
    try:
        night = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
    except ValueError:
        return False
    return meet_at[:10] == night and meet_at[11:13] < "05"


@router.post(MeetingRoutes.BY_TRIP, response_model=Meeting, status_code=status.HTTP_201_CREATED)
def create_meeting(
    trip_id: str,
    body: CreateMeetingRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Meeting:
    spend_message_budget(current_user)
    place = body.place.strip()
    if not place:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Vul in waar jullie verzamelen.")
    purpose = (body.purpose or "").strip()
    try:
        day = supabase.table(Tables.EVENT_DAYS).select("id, event_id, date, participants").eq("id", body.day_id).execute().data
        if not day:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deze dag bestaat niet meer.")
        # The day must belong to this trip (a single-day trip is its day's id), or the message would go to the
        # participants of another trip, with text the member chose.
        if trip_id not in (day[0].get("id"), day[0].get("event_id")):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deze dag hoort niet bij dit evenement.")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(day[0].get("date") or "")) and not _on_day(body.meet_at, day[0]["date"]):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="De tijd valt niet op de gekozen dag.")
        row = supabase.table(Tables.MEETING_POINTS).insert({
            "trip_id": trip_id, "day_id": body.day_id, "meet_at": body.meet_at.replace("T", " "),
            "place": place, "created_by": current_user,
            # Left out when empty, so a meeting point without one still saves before migration v2.53.
            **({"purpose": purpose} if purpose else {}),
        }).execute().data[0]
        # Whoever sets it is there.
        mine = {"meeting_id": row["id"], "user_name": current_user, "answer": "coming"}
        supabase.table(Tables.MEETING_ANSWERS).upsert(mine, on_conflict="meeting_id,user_name").execute()
    except HTTPException:
        raise
    except Exception as e:
        raise _unavailable("save a meeting point", e)

    others = set(day[0].get("participants") or []) - {current_user}
    if others:
        content = M.DM_MEETING.format(
            time=body.meet_at[11:], place=discord_bot.escape_markdown(place),
            purpose_line=f"\nWaarvoor: {discord_bot.escape_markdown(purpose)}" if purpose else "",
            creator=discord_bot.escape_markdown(current_user),
        )
        background_tasks.add_task(
            notification_service.broadcast_category_dm,
            settings.discord_bot_token, NotificationCategory.MEETING_POINT, content, eligible_names=others,
        )
    return {**row, "answers": [mine]}


@router.put(MeetingRoutes.ANSWER, status_code=status.HTTP_204_NO_CONTENT)
def answer_meeting(
    trip_id: str, meeting_id: str, body: AnswerMeetingRequest, current_user: str = Depends(get_current_user),
) -> None:
    _get_or_404(trip_id, meeting_id)
    try:
        table = supabase.table(Tables.MEETING_ANSWERS)
        if body.answer is None:
            table.delete().eq("meeting_id", meeting_id).eq("user_name", current_user).execute()
        else:
            table.upsert(
                {"meeting_id": meeting_id, "user_name": current_user, "answer": body.answer},
                on_conflict="meeting_id,user_name",
            ).execute()
    except Exception as e:
        raise _unavailable("answer a meeting point", e)


@router.delete(MeetingRoutes.DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def delete_meeting(trip_id: str, meeting_id: str, current_user: str = Depends(get_current_user)) -> None:
    row = _get_or_404(trip_id, meeting_id)
    require_owner_or_admin(current_user, row.get("created_by"), "Alleen wie dit heeft gezet (of een admin) kan het verwijderen.")
    try:
        supabase.table(Tables.MEETING_POINTS).delete().eq("id", meeting_id).execute()
    except Exception as e:
        raise _unavailable("delete a meeting point", e)
