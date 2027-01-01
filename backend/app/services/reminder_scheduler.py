"""
Scheduled Discord notifications — event reminders and ticket-sale timing.

`check_and_send_reminders` runs daily at 08:00 and sends notifications for
upcoming events at 7-day, 1-day, and same-day intervals, anchored to the
*first con day* of the trip (not counting hotel-only travel days) — one
reminder cycle per event, not one per day, now that a multi-day trip is a
single `events` row rather than N separate calendar rows.

`check_and_send_ride_reminders` runs every 5 minutes and tells the driver and
passengers of a ride that it leaves within the hour, once (`rides.reminded_at`).

`check_and_send_ticket_reminders` runs on a tighter interval (every 15 min)
since ticket_sale_start carries an exact time, not just a date — it notifies
24 hours before sale opens, and again the moment it opens.

Only per-user opt-in DMs (notification_service, per-category) are sent —
reminders never post to the public Discord channel, which is reserved for
announcements an admin explicitly checks "ook naar Discord sturen" for.
Sent reminders are recorded on the events row (`reminders_sent` /
`ticket_reminders_sent`) so duplicates are never posted, even after a restart.
"""

from __future__ import annotations

from datetime import UTC, datetime, date, timedelta
from zoneinfo import ZoneInfo

from app import messages as M
from app.config import get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.services import discord_bot, notification_service
from app.services.notification_service import NotificationCategory

logger = get_logger(__name__)

# Events and ticket sales are entered in Dutch local time, but the server (a
# container) runs on UTC, so "today" and "now" have to be Dutch ones explicitly.
LOCAL_TZ = ZoneInfo("Europe/Amsterdam")


# A ticket sale that opened this long ago is not announced any more.
_STALE_AFTER = timedelta(hours=12)


def _local_now() -> datetime:
    """The current Dutch wall-clock time, without a timezone (like the dates it is compared to)."""
    return datetime.now(LOCAL_TZ).replace(tzinfo=None)

# How long before departure the riders are told.
_RIDE_LEAD = timedelta(minutes=60)

# Intervals checked each run: label → days before event
_INTERVALS: dict[str, int] = {
    "7d":     7,
    "1d":     1,
    "day_of": 0,
}

_REMINDER_CATEGORY: dict[str, str] = {
    "7d":     NotificationCategory.EVENT_REMINDER_7D,
    "1d":     NotificationCategory.EVENT_REMINDER_1D,
    "day_of": NotificationCategory.EVENT_REMINDER_DAY_OF,
}

_REMINDER_DM_TEMPLATE: dict[str, str] = {
    "7d":     M.DM_EVENT_REMINDER_7D,
    "1d":     M.DM_EVENT_REMINDER_1D,
    "day_of": M.DM_EVENT_REMINDER_DAY_OF,
}


def _parse_date(date_str: str) -> date | None:
    for fmt in ("%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(date_str, fmt).date()
        except ValueError:
            continue
    return None


def countdown_date(days: list[dict]) -> date | None:
    """What "X days until the event" counts to: the first actual con day, so a hotel-only travel day does not shift it;
    the earliest day overall when there is no con day at all."""
    con_days = [d for d in days if d.get("has_con", True)]
    return min((dt for d in con_days or days if (dt := _parse_date(d["date"]))), default=None)


def _location_line(location: str | None) -> str:
    return f"\n📍 {location}" if location else ""


async def check_and_send_reminders() -> None:
    settings = get_settings()
    if not settings.discord_bot_token:
        return

    now = _local_now()
    # Also run when the server starts, so a notice whose 08:00 was missed still goes out that day. Not at night.
    if not 8 <= now.hour < 22:
        return
    today = now.date()

    try:
        events = supabase.table(Tables.EVENTS).select(
            "id, event_name, location, reminders_sent"
        ).execute().data
        days = supabase.table(Tables.EVENT_DAYS).select(
            "event_id, date, has_con"
        ).execute().data
    except Exception as e:
        logger.error("Reminders: DB fetch failed: %s", e)
        return

    days_by_event: dict[str, list[dict]] = {}
    for d in days:
        days_by_event.setdefault(d["event_id"], []).append(d)

    for event in events:
        event_days = days_by_event.get(event["id"], [])
        event_date = countdown_date(event_days)
        if not event_date:
            continue

        already_sent: list[str] = event.get("reminders_sent") or []

        for label, days_before in _INTERVALS.items():
            if label in already_sent:
                continue
            # Due on its day, and still due the day after, so one missed 08:00 run (a restart) does
            # not skip the notice for good. The sent mark stops a second one.
            late = (today - (event_date - timedelta(days=days_before))).days
            if late not in (0, 1) or today > event_date:
                continue
            # "Morgen" on the day itself is wrong; that day has its own notice.
            if late and today == event_date:
                continue

            # Due — send notification and mark as sent
            try:
                notification_service.broadcast_category_dm(
                    settings.discord_bot_token,
                    _REMINDER_CATEGORY[label],
                    _REMINDER_DM_TEMPLATE[label].format(
                        event_name=event["event_name"],
                        date=event_date.strftime("%d-%m-%Y"),
                        location_line=_location_line(event.get("location")),
                    ),
                )
                supabase.table(Tables.EVENTS).update(
                    {"reminders_sent": already_sent + [label]}
                ).eq("id", event["id"]).execute()
                logger.info("Reminders: sent '%s' reminder for '%s'", label, event["event_name"])
            except Exception as e:
                logger.error(
                    "Reminders: failed to send '%s' for '%s': %s",
                    label,
                    event["event_name"],
                    e,
                )


def _profile_names() -> dict[str, str]:
    """Every name a member can be stored under (name, Discord username, former names), lowercased, to their name."""
    rows = supabase.table(Tables.PROFILES).select("name, discord_username, aliases").execute().data
    names: dict[str, str] = {}
    for row in rows:
        for alias in row.get("aliases") or []:
            names[alias.lower()] = row["name"]
    # A current name or username wins over somebody else's former name.
    for row in rows:
        if row.get("discord_username"):
            names[row["discord_username"].lower()] = row["name"]
    for row in rows:
        names[row["name"].lower()] = row["name"]
    return names


async def check_and_send_ride_reminders() -> None:
    """"Sam vertrekt om 09:00 vanaf ..." to everyone in a car that leaves within the hour."""
    settings = get_settings()
    now = _local_now()

    try:
        rides = (
            supabase.table(Tables.RIDES)
            .select("*")
            .gte("departure_time", now.strftime("%Y-%m-%d"))
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Ride reminders: DB fetch failed: %s", e)
        return

    due: list[tuple[dict, datetime]] = []
    for ride in rides:
        if ride.get("reminded_at") or ride.get("time_known") is False:
            continue
        try:
            leaves = datetime.fromisoformat(str(ride.get("departure_time"))[:16])
        except ValueError:
            continue
        if now < leaves <= now + _RIDE_LEAD:
            due.append((ride, leaves))
    if not due:
        return

    try:
        names = _profile_names()
    except Exception as e:
        logger.error("Ride reminders: could not read the members: %s", e)
        return

    for ride, leaves in due:
        # Marked first: a message that is not sent is better than one every five minutes.
        try:
            supabase.table(Tables.RIDES).update({"reminded_at": datetime.now(UTC).isoformat()}).eq("id", ride["id"]).execute()
        except Exception as e:
            logger.error("Ride reminders: could not mark ride %s (is migration v2.51 run?): %s", ride["id"], e)
            continue

        def resolve(stored: str) -> str:
            return names.get(stored.lower(), stored)

        # To an activity there are several cars in one ride, each with its own driver.
        cars = [(ride["driver"], ride.get("passengers") or [])] if ride.get("direction") != "Restaurant" else [
            (c["name"], c.get("passengers") or []) for c in ride.get("restaurant_drivers") or [] if c.get("name")
        ]
        time = leaves.strftime("%H:%M")
        start = discord_bot.escape_markdown(ride.get("start_location") or "de afgesproken plek")
        messages_by_group: list[tuple[set[str], str]] = []
        for stored_driver, stored_passengers in cars:
            driver = resolve(stored_driver)
            passengers = list(dict.fromkeys(n for p in stored_passengers if (n := resolve(p)) != driver))
            riders_line = f"👥 Met: {discord_bot.escape_markdown(', '.join(passengers))}" if passengers else "Er rijdt niemand met je mee."
            messages_by_group.append(({driver}, M.DM_RIDE_REMINDER_DRIVER.format(time=time, start_location=start, riders_line=riders_line)))
            if passengers:
                messages_by_group.append((
                    set(passengers),
                    M.DM_RIDE_REMINDER_PASSENGER.format(driver=discord_bot.escape_markdown(driver), time=time, start_location=start),
                ))
        for recipients, content in messages_by_group:
            notification_service.broadcast_category_dm(
                settings.discord_bot_token,
                NotificationCategory.RIDE_REMINDER,
                content,
                eligible_names=recipients,
                url=f"/rides/{ride['id']}",
            )
        logger.info("Ride reminders: sent for ride %s", ride["id"])


async def check_and_send_ticket_reminders() -> None:
    """24h-before and at-open ticket sale notifications — checked frequently
    since ticket_sale_start carries an exact time, not just a date."""
    settings = get_settings()
    if not settings.discord_bot_token:
        return

    now = _local_now()

    try:
        resp = supabase.table(Tables.EVENTS).select(
            "id, event_name, ticket_sale_start, ticket_url, ticket_reminders_sent"
        ).execute()
    except Exception as e:
        logger.error("Ticket reminders: DB fetch failed: %s", e)
        return

    for event in resp.data:
        raw = event.get("ticket_sale_start")
        if not raw:
            continue
        try:
            sale_at = datetime.fromisoformat(raw)
        except ValueError:
            continue
        if sale_at.tzinfo is not None:
            sale_at = sale_at.astimezone(LOCAL_TZ).replace(tzinfo=None)

        already_sent: list[str] = event.get("ticket_reminders_sent") or []
        to_send: list[str] = []

        if "24h" not in already_sent and sale_at - timedelta(hours=24) <= now < sale_at:
            to_send.append("24h")
        if "open" not in already_sent and now >= sale_at:
            to_send.append("open")

        if now >= sale_at + _STALE_AFTER:
            # A sale that opened long ago (a past event, or a date entered
            # after the fact): nobody wants "tickets are open!" now. Record it
            # as handled so it is not looked at again, without sending.
            missing = [p for p in ("24h", "open") if p not in already_sent]
            if missing:
                try:
                    supabase.table(Tables.EVENTS).update(
                        {"ticket_reminders_sent": already_sent + missing}
                    ).eq("id", event["id"]).execute()
                except Exception as e:
                    logger.error("Ticket reminders: failed to mark stale '%s': %s", event["event_name"], e)
            continue

        if not to_send:
            continue

        for phase in to_send:
            try:
                if phase == "24h":
                    notification_service.broadcast_category_dm(
                        settings.discord_bot_token,
                        NotificationCategory.TICKET_SALE,
                        M.DM_TICKET_SALE_24H.format(
                            event_name=event["event_name"],
                            ticket_sale_start=sale_at.strftime("%d-%m-%Y om %H:%M"),
                        ),
                    )
                else:
                    notification_service.broadcast_category_dm(
                        settings.discord_bot_token,
                        NotificationCategory.TICKET_SALE,
                        M.DM_TICKET_SALE_OPEN.format(event_name=event["event_name"]),
                    )
                logger.info("Ticket reminders: sent '%s' for '%s'", phase, event["event_name"])
            except Exception as e:
                logger.error(
                    "Ticket reminders: failed to send '%s' for '%s': %s", phase, event["event_name"], e
                )

        try:
            supabase.table(Tables.EVENTS).update(
                {"ticket_reminders_sent": already_sent + to_send}
            ).eq("id", event["id"]).execute()
        except Exception as e:
            logger.error("Ticket reminders: failed to mark sent for '%s': %s", event["event_name"], e)
