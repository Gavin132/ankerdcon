"""Days of an event that change: moving them to another date, and the id a trip goes by."""
from __future__ import annotations

import re
from datetime import datetime
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger

logger = get_logger(__name__)

# Kept under the id the frontend uses for the trip, so they follow it when that id changes.
_BY_TRIP = (Tables.RIDE_COSTS, Tables.PARKING_SPOTS, Tables.MEETING_POINTS)


def rename_trip(old_id: str, new_id: str) -> None:
    """A trip goes by its one day's id, and by its event's once it has more days. What is stored under the old one moves
    along. Best effort per table: a table a later migration adds may not be there yet."""
    if old_id == new_id:
        return
    for table in _BY_TRIP:
        try:
            supabase.table(table).update({"trip_id": new_id}).eq("trip_id", old_id).execute()
        except Exception as e:
            logger.error("Could not move %s from trip %s to %s: %s", table, old_id, new_id, e)


def _shifted(when: Any, days: int) -> str | None:
    """"2027-01-16T09:00" some days on; None when there is nothing to move."""
    text = str(when or "")
    if not re.match(r"\d{4}-\d{2}-\d{2}", text):
        return None
    return (date.fromisoformat(text[:10]) + timedelta(days=days)).isoformat() + text[10:]


def move_activity_cars(meal: dict, updates: dict) -> None:
    """An activity gets another time or day (`updates`, of the meal that was): the ride to it moves just as far, and gets
    its reminder again. Never raises."""
    new_time = updates.get("time")
    other_day = updates.get("linked_event_id", meal.get("linked_event_id")) != meal.get("linked_event_id")
    if not (new_time or other_day) or not meal.get("id"):
        return
    try:
        by = timedelta()
        if new_time:
            by = datetime.fromisoformat(str(new_time)[:16]) - datetime.fromisoformat(str(meal.get("time") or "")[:16])
        if not by and not other_day:
            return
        for ride in supabase.table(Tables.RIDES).select("*").eq("linked_meal_id", meal["id"]).eq("direction", "Restaurant").execute().data or []:
            after: dict[str, Any] = {}
            if by:
                leaves = datetime.fromisoformat(str(ride.get("departure_time") or "")[:16]) + by
                after = {"departure_time": leaves.isoformat(timespec="minutes"), **({"reminded_at": None} if ride.get("reminded_at") else {})}
            if other_day and ride.get("linked_event_id"):
                after["linked_event_id"] = updates["linked_event_id"]
            if not after:
                continue
            supabase.table(Tables.RIDES).update(after).eq("id", ride["id"]).execute()
    except Exception as e:
        logger.error("Could not move the cars to activity %s along: %s", meal["id"], e)


def move_days(days: list[dict], moves: dict[str, date], old_date: Callable[[str], date | None]) -> None:
    """Move days to their new dates, with the rides, activities and meeting points on them. Sign-ups, rooms and costs
    hang on the day or the event and stay. There is no transaction, so everything is read first and a failure halfway
    is put back."""
    writes: list[tuple[str, str, dict, dict]] = []  # table, id, what it was, what it becomes

    def plan(table: str, row: dict, column: str, by: int, extra: dict | None = None) -> None:
        new = _shifted(row.get(column), by)
        if new and new != row.get(column):
            after = {column: new, **(extra or {})}
            writes.append((table, row["id"], {k: row.get(k) for k in after}, after))

    # An event has each date once, so the day at the front of the move goes first and makes room for the next.
    first = next(((moves[d["id"]], was) for d in days if moves.get(d["id"]) and (was := old_date(d["date"]))), None)
    later = bool(first and first[0] > first[1])
    for day in sorted(days, key=lambda d: old_date(d["date"]) or date.min, reverse=later):
        target = moves.get(day["id"])
        was = old_date(day["date"])
        if not target or not was or target == was:
            continue
        by = (target - was).days
        meals = supabase.table(Tables.MEALS).select("id, time").eq("linked_event_id", day["id"]).execute().data or []
        rides = {
            r["id"]: r for r in
            supabase.table(Tables.RIDES).select("*").eq("linked_event_id", day["id"]).execute().data or []
        }
        if meals:
            # A ride to an activity may only be linked to the activity.
            for r in supabase.table(Tables.RIDES).select("*").in_("linked_meal_id", [m["id"] for m in meals]).execute().data or []:
                rides[r["id"]] = r
        for meal in meals:
            plan(Tables.MEALS, meal, "time", by)
        for ride in rides.values():
            plan(Tables.RIDES, ride, "departure_time", by, {"reminded_at": None} if ride.get("reminded_at") else None)
        try:
            meetings = supabase.table(Tables.MEETING_POINTS).select("id, meet_at").eq("day_id", day["id"]).execute().data or []
        except Exception as e:
            logger.warning("No meeting points to move with day %s: %s", day["id"], e)
            meetings = []
        for meeting in meetings:
            plan(Tables.MEETING_POINTS, meeting, "meet_at", by)
        writes.append((Tables.EVENT_DAYS, day["id"], {"date": day["date"]}, {"date": target.isoformat()}))

    done: list[tuple[str, str, dict]] = []
    try:
        for table, row_id, before, after in writes:
            supabase.table(table).update(after).eq("id", row_id).execute()
            done.append((table, row_id, before))
    except Exception:
        for table, row_id, before in reversed(done):
            try:
                supabase.table(table).update(before).eq("id", row_id).execute()
            except Exception as e:
                logger.error("Could not put %s %s back after a move that failed: %s", table, row_id, e)
        raise
