import hashlib
import hmac
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import PlainTextResponse

from app.config import Settings, get_settings
from app.constants import API_PREFIX, Tables
from app.core.atomic import update_list
from app.core.logging import get_logger
from app.dependencies import act_for_anyone, act_for_anyone_bulk, get_admin_user, get_current_user, require_admin_for_finished_trip
from app.models.calendar import (
    BulkCreateHotelRoomsRequest,
    CalendarBulkRsvpRequest,
    CalendarEvent,
    CalendarRsvpRequest,
    CreateHotelRoomRequest,
    HotelRoom,
    HotelRoomAssignRequest,
    HotelRoomCreated,
    HotelRoomLeaveRequest,
    HotelRoomMoves,
    UpdateHotelRoomRequest,
)
from app.routes import CalendarRoutes
from app.core.database import supabase
from app.services import hotel_rooms

logger = get_logger(__name__)
router = APIRouter(prefix=CalendarRoutes.PREFIX, tags=["calendar"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."


def _parse_event_date(date_str: str) -> datetime | None:
    for fmt in ("%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(date_str, fmt)
        except ValueError:
            continue
    return None


def _ics_escape(s: str) -> str:
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _feed_token(settings: Settings) -> str:
    """The secret that makes a calendar subscription link work. A calendar app
    can't log in, so the link itself is the credential; without it the feed
    would show every event's name, place and description to anyone."""
    if settings.calendar_feed_token:
        return settings.calendar_feed_token
    key = (settings.supabase_jwt_secret or settings.supabase_secret_key).encode()
    return hmac.new(key, b"ankerd-calendar-feed", hashlib.sha256).hexdigest()[:32]


def _load_calendar_rows() -> list[dict]:
    """Adapter: builds CalendarEvent-shaped rows from `events` + `event_days`
    so every existing consumer (frontend, ICS feed, reminders, link previews)
    keeps working against the same shape while the real data lives in the
    new parent/child tables.

    `id` is the event_days id — this preserves today's per-day id semantics,
    since meals/rides/cosplays/hotel-rooms and RSVP all key off of it.
    `multi_day_id` is set to the parent event's id only when that event has
    more than one day (left unset for a genuinely single-day event), so
    DayStrip / multi-day navigation on the frontend triggers exactly like it
    did against the old calendar table.
    """
    events = {e["id"]: e for e in supabase.table(Tables.EVENTS).select("*").execute().data}
    days = supabase.table(Tables.EVENT_DAYS).select("*").order("date").execute().data

    days_per_event: dict[str, int] = {}
    for d in days:
        days_per_event[d["event_id"]] = days_per_event.get(d["event_id"], 0) + 1

    rows = []
    for day in days:
        event = events.get(day["event_id"])
        if not event:
            continue  # orphaned day row — shouldn't happen, skip defensively
        rows.append({
            "id": day["id"],
            "event_group_id": event.get("event_group_id"),
            "event_id": event["id"],
            "multi_day_id": event["id"] if days_per_event[event["id"]] > 1 else None,
            "event_name": event["event_name"],
            "date": day["date"],
            "has_con": day.get("has_con", True),
            "is_hotel": event.get("is_hotel", False),
            "event_type": event.get("event_type"),
            "hotel_location": event.get("hotel_location"),
            "hotel_location_lat": event.get("hotel_location_lat"),
            "hotel_location_lng": event.get("hotel_location_lng"),
            "hotel_location_maps_url": event.get("hotel_location_maps_url"),
            "hotel_info": event.get("hotel_info"),
            "hotel_booking_name": event.get("hotel_booking_name"),
            "participants": day.get("participants") or [],
            "image_url": event.get("image_url"),
            "description": event.get("description"),
            "location": event.get("location"),
            "location_lat": event.get("location_lat"),
            "location_lng": event.get("location_lng"),
            "location_maps_url": event.get("location_maps_url"),
            "website": event.get("website"),
            "ticket_url": event.get("ticket_url"),
            "ticket_sale_start": event.get("ticket_sale_start"),
            "ticket_types": event.get("ticket_types"),
            "locker_info": event.get("locker_info"),
            "parking_info": event.get("parking_info"),
            "special_instructions": event.get("special_instructions"),
            "what_to_bring": event.get("what_to_bring"),
        })
    return rows


@router.get(CalendarRoutes.FEED, response_class=PlainTextResponse, include_in_schema=False)
def calendar_feed(token: str = "", settings: Settings = Depends(get_settings)) -> PlainTextResponse:
    """ICS subscription feed for Google Calendar and the like. Calendar apps
    can't log in, so access is by the secret token in the link (see FEED_URL)."""
    if not hmac.compare_digest(token.encode(), _feed_token(settings).encode()):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Niet gevonden.")
    try:
        events = _load_calendar_rows()
    except Exception as e:
        logger.error("Failed to fetch calendar for ICS feed: %s", e)
        # An empty calendar would make a subscribed phone delete every event on its next sync; an error keeps them.
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Agenda tijdelijk niet beschikbaar.")

    dtstamp = datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Ankerd Con//Calendar Feed//NL",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Ankerd Con",
        "X-WR-CALDESC:Ankerd Con evenementen",
        "X-WR-TIMEZONE:Europe/Amsterdam",
    ]

    for ev in events:
        date = _parse_event_date(ev.get("date") or "")
        if not date:
            continue
        dtstart = date.strftime("%Y%m%d")
        dtend = (date + timedelta(days=1)).strftime("%Y%m%d")
        lines += [
            "BEGIN:VEVENT",
            f"UID:{ev['id']}@ankerdcon",
            f"DTSTART;VALUE=DATE:{dtstart}",
            f"DTEND;VALUE=DATE:{dtend}",
            f"DTSTAMP:{dtstamp}",
            f"SUMMARY:{_ics_escape(ev.get('event_name') or 'Evenement')}",
        ]
        if ev.get("location"):
            lines.append(f"LOCATION:{_ics_escape(ev['location'])}")
        if ev.get("description"):
            lines.append(f"DESCRIPTION:{_ics_escape(ev['description'])}")
        if ev.get("website"):
            lines.append(f"URL:{_ics_escape(ev['website'])}")
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")

    return PlainTextResponse(
        "\r\n".join(lines),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": "inline; filename=ankerd-con.ics"},
    )


@router.get(CalendarRoutes.FEED_URL)
def calendar_feed_url(
    _: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """The subscription link, with its secret — only for signed-in members."""
    return {"path": f"{API_PREFIX}{CalendarRoutes.PREFIX}{CalendarRoutes.FEED}?token={_feed_token(settings)}"}


@router.get(CalendarRoutes.LIST, response_model=list[CalendarEvent])
def list_events(_: str = Depends(get_current_user)) -> list[CalendarEvent]:
    try:
        return _load_calendar_rows()
    except Exception as e:
        logger.error("Failed to list calendar events: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(CalendarRoutes.RSVP, status_code=status.HTTP_204_NO_CONTENT)
def rsvp_event(event_id: str, body: CalendarRsvpRequest, current_user: str = Depends(get_current_user)) -> None:
    """Add a user to the participants array for this specific day only.
    `event_id` is an event_days id (see _load_calendar_rows)."""
    user_name = act_for_anyone(current_user, body.user_name, adding=True)
    require_admin_for_finished_trip(current_user, event_id, [user_name])
    update_list(
        Tables.EVENT_DAYS, event_id, "participants",
        lambda names, _row: None if user_name in names else names + [user_name],
        not_found="Evenement niet gevonden.",
    )


@router.post(CalendarRoutes.LEAVE, status_code=status.HTTP_204_NO_CONTENT)
def leave_event(event_id: str, body: CalendarRsvpRequest, current_user: str = Depends(get_current_user)) -> None:
    """Remove a user from the participants array for this specific day only."""
    user_name = act_for_anyone(current_user, body.user_name)
    require_admin_for_finished_trip(current_user, event_id, [user_name])
    update_list(
        Tables.EVENT_DAYS, event_id, "participants",
        lambda names, _row: [n for n in names if n != user_name] if user_name in names else None,
        not_found="Evenement niet gevonden.",
    )


@router.post(CalendarRoutes.RSVP_BULK, status_code=status.HTTP_204_NO_CONTENT)
def rsvp_event_bulk(event_id: str, body: CalendarBulkRsvpRequest, current_user: str = Depends(get_current_user)) -> None:
    """Add several people to this day at once — one profile lookup and one
    write, instead of the per-name request signing a group up used to need."""
    names = act_for_anyone_bulk(current_user, body.user_names, adding=True)
    require_admin_for_finished_trip(current_user, event_id, names)

    def add(existing: list, _row: dict) -> list | None:
        new = [n for n in names if n not in existing]
        return existing + new if new else None

    update_list(Tables.EVENT_DAYS, event_id, "participants", add, not_found="Evenement niet gevonden.")


@router.post(CalendarRoutes.LEAVE_BULK, status_code=status.HTTP_204_NO_CONTENT)
def leave_event_bulk(event_id: str, body: CalendarBulkRsvpRequest, current_user: str = Depends(get_current_user)) -> None:
    """Remove several people from this day at once."""
    names = act_for_anyone_bulk(current_user, body.user_names)
    require_admin_for_finished_trip(current_user, event_id, names)

    def remove(existing: list, _row: dict) -> list | None:
        remaining = [n for n in existing if n not in names]
        return remaining if len(remaining) != len(existing) else None

    update_list(Tables.EVENT_DAYS, event_id, "participants", remove, not_found="Evenement niet gevonden.")


# ── Hotel Rooms ────────────────────────────────────────────────────────────────
# Who may do what with a room (the one place this is written down; docs/security.md repeats it):
#   see the rooms ........ every member
#   create one, or many .. every member (not a read-only one)
#   edit one ............. every member (not a read-only one): number, floor, notes, capacity and who sleeps in it,
#                          so a member can put other members in and take them out (`update_hotel_room`)
#   sign someone up/off .. every member (not a read-only one), through assign / leave
#   delete one ........... admins only (`admin_delete_hotel_room` in routers/admin.py)
# A read-only member ("kijker") is refused on every write by `get_current_user`. Names put in a room have to be
# members, so nobody can fill a room with made-up names (`act_for_anyone_bulk(adding=True)`).
# A person sleeps in ONE room of a hotel: every write that puts someone in a room (create with occupants, edit, assign)
# goes through `services/hotel_rooms.py`, which moves them out of the other rooms and says so in its response.

def _hotel_group_key(event_id: str) -> tuple[str, bool]:
    """Resolve an event_days id to its parent event — now always the real,
    single source of truth for hotel rooms (every day already points at
    exactly one real parent, no more multi_day_id-or-self fallback needed)."""
    try:
        day_resp = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", event_id).execute()
    except Exception as e:
        logger.error("Failed to fetch event day %s for hotel group key: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not day_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")

    parent_id = day_resp.data[0]["event_id"]
    try:
        event_resp = supabase.table(Tables.EVENTS).select("is_hotel").eq("id", parent_id).execute()
    except Exception as e:
        logger.error("Failed to fetch event %s for hotel group key: %s", parent_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not event_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")

    return parent_id, event_resp.data[0].get("is_hotel", False)


@router.get(CalendarRoutes.HOTEL_ROOMS, response_model=list[HotelRoom])
def list_hotel_rooms(event_id: str, _: str = Depends(get_current_user)) -> list[HotelRoom]:
    group_key, _ = _hotel_group_key(event_id)
    try:
        return supabase.table(Tables.HOTEL_ROOMS).select("*").eq("event_id", group_key).order("room_number").execute().data
    except Exception as e:
        logger.error("Failed to list hotel rooms for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(CalendarRoutes.HOTEL_ROOMS, response_model=HotelRoomCreated, status_code=status.HTTP_201_CREATED)
def create_hotel_room(
    event_id: str,
    body: CreateHotelRoomRequest,
    current_user: str = Depends(get_current_user),
) -> HotelRoomCreated:
    group_key, is_hotel = _hotel_group_key(event_id)
    if not is_hotel:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dit evenement heeft geen hotel.")
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    data["event_id"] = group_key
    # Same rule as assigning people to a room: anyone may be put in.
    names = act_for_anyone_bulk(current_user, body.occupants, adding=True)
    data["occupants"] = hotel_rooms.distinct_people_names(names)
    if body.capacity is not None and len(data["occupants"]) > body.capacity:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=hotel_rooms.too_many_message(len(data["occupants"]), body.capacity, replacing=True),
        )
    try:
        resp = supabase.table(Tables.HOTEL_ROOMS).insert(data).execute()
        room = resp.data[0]
    except Exception as e:
        logger.error("Failed to create hotel room for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    # The new room has its people from the start; now they leave the other rooms of the hotel.
    moved = hotel_rooms.take_out_of_other_rooms(group_key, room["id"], data["occupants"]) if data["occupants"] else []
    return {**room, "moved": moved}


@router.post(CalendarRoutes.HOTEL_ROOMS_BULK, response_model=list[HotelRoom], status_code=status.HTTP_201_CREATED)
def bulk_create_hotel_rooms(
    event_id: str,
    body: BulkCreateHotelRoomsRequest,
    _: str = Depends(get_admin_user),
) -> list[HotelRoom]:
    """Generate a batch of blank rooms at once (e.g. "10 rooms of 2, 2 rooms of
    3") instead of adding each one by hand — room numbers are left empty since
    hotels usually only hand those out at check-in."""
    group_key, is_hotel = _hotel_group_key(event_id)
    if not is_hotel:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dit evenement heeft geen hotel.")

    rows = [
        {"event_id": group_key, "capacity": batch.capacity, "occupants": []}
        for batch in body.batches
        for _i in range(batch.count)
    ]
    try:
        resp = supabase.table(Tables.HOTEL_ROOMS).insert(rows).execute()
        return resp.data
    except Exception as e:
        logger.error("Failed to bulk-create hotel rooms for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(CalendarRoutes.HOTEL_ROOM, response_model=HotelRoomMoves)
def update_hotel_room(
    event_id: str,
    room_id: str,
    body: UpdateHotelRoomRequest,
    current_user: str = Depends(get_current_user),
) -> HotelRoomMoves:
    """Edit a room, including who sleeps in it. A field sent as null is cleared, a field left out is kept, and
    `occupants` replaces the whole list. The room may not end up with more people than its capacity. Everyone in the
    list who sleeps in another room of the hotel is moved here; the response says who (`moved`)."""
    group_key, _ = _hotel_group_key(event_id)
    try:
        rows = supabase.table(Tables.HOTEL_ROOMS).select("event_id, capacity, occupants").eq("id", room_id).execute().data
    except Exception as e:
        logger.error("Failed to read hotel room %s: %s", room_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows or rows[0].get("event_id") != group_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Kamer niet gevonden.")
    room = rows[0]

    fields = {f: getattr(body, f) for f in body.model_fields_set if f != "occupants"}
    capacity_changed = "capacity" in fields

    moved: list[dict] = []
    if body.occupants is not None:
        wanted = list(dict.fromkeys(n.strip() for n in body.occupants if n and n.strip()))
        already = set(room.get("occupants") or [])
        # Names that are in the room already stay, whatever they are; anyone new has to be a member.
        act_for_anyone_bulk(current_user, [n for n in wanted if n not in already], adding=True)

        moved = hotel_rooms.put_people_in_room(
            group_key, room_id, wanted, replace=True,
            capacity=fields["capacity"] if capacity_changed else hotel_rooms.KEEP_CAPACITY,
        )
    elif capacity_changed:
        count = hotel_rooms.count_people(room.get("occupants") or [])
        if fields["capacity"] is not None and count > fields["capacity"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=hotel_rooms.too_many_message(count, fields["capacity"], replacing=True),
            )

    if fields:
        try:
            done = supabase.table(Tables.HOTEL_ROOMS).update(fields).eq("id", room_id).execute().data
        except Exception as e:
            logger.error("Failed to update hotel room %s: %s", room_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
        if not done:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Kamer niet gevonden.")
    return HotelRoomMoves(moved=moved)


@router.post(CalendarRoutes.HOTEL_ROOM_ASSIGN, response_model=HotelRoomMoves)
def assign_hotel_room(
    event_id: str,
    room_id: str,
    body: HotelRoomAssignRequest,
    current_user: str = Depends(get_current_user),
) -> HotelRoomMoves:
    """Give people a bed in this room. Someone who sleeps in another room of the hotel is moved here (`moved`);
    a full room refuses before anybody leaves their old one."""
    group_key, _ = _hotel_group_key(event_id)
    user_names = act_for_anyone_bulk(current_user, body.user_names, adding=True)
    return HotelRoomMoves(moved=hotel_rooms.put_people_in_room(group_key, room_id, user_names))


@router.post(CalendarRoutes.HOTEL_ROOM_LEAVE, status_code=status.HTTP_204_NO_CONTENT)
def leave_hotel_room(
    event_id: str,
    room_id: str,
    body: HotelRoomLeaveRequest,
    current_user: str = Depends(get_current_user),
) -> None:
    user_name = act_for_anyone(current_user, body.user_name)
    update_list(
        Tables.HOTEL_ROOMS, room_id, "occupants",
        lambda occupants, _row: [o for o in occupants if o != user_name] if user_name in occupants else None,
        not_found="Kamer niet gevonden.",
    )
