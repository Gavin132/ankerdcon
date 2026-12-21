"""
"Who brings a car?" in Discord (issue 113): one message per trip with a button per number of seats (2 to 7).

Pressing one registers the member's car like "Ik neem mijn auto mee" in the app, on the days they are signed up for
(every day when on none). With a hotel: a Heen ride on the first of those days and a Terug ride on the last. Without
one they go home every night: a Heen and a Terug ride on each day. Time and starting point stay open. Pressing another
number changes the seats and adds rides that are missing;
"niet" takes the car back. "Ik weet het nog niet" notes the member in `car_call_unsure` (migration v2.55) until they pick one of
the others; the message counts them. The message shows how many cars and seats there are (per day on a trip of more than one),
and how many are unsure, never whose (admins see the names in the app). Needs DISCORD_BOT_TOKEN,
DISCORD_PUBLIC_KEY and DISCORD_POLL_CHANNEL_ID (the same channel as the ticket polls).

Nothing about the post is stored: the id of the trip is in each button, and a click says which message it was on. So the
message follows presses in Discord, not cars registered or removed in the app.
"""
from datetime import datetime
from typing import Any

import requests

from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.services.discord_bot import escape_markdown
from app.services.discord_polls import event_title

logger = get_logger(__name__)

_DISCORD_API = "https://discord.com/api/v10"
SEATS = range(2, 8)
NONE = "none"
UNSURE = "unsure"
PREFIX = "cc"
# The same time stand-in the app uses for "sometime that day" (utils/bringCar.ts).
_SOMETIME = "23:59"


class CarCallError(Exception):
    """Something to tell the admin or the clicker, in Dutch."""


def _date_key(value: str) -> str:
    for fmt in ("%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value[:10], fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise CarCallError("Een dag van dit evenement heeft geen geldige datum.")


def trip_days(event_id: str) -> list[dict[str, Any]]:
    days = supabase.table(Tables.EVENT_DAYS).select("*").eq("event_id", event_id).execute().data or []
    if not days:
        raise CarCallError("Dit evenement bestaat niet (meer).")
    return sorted(days, key=lambda d: _date_key(d["date"]))


def _rides(day_ids: list[str]) -> list[dict[str, Any]]:
    rows = supabase.table(Tables.RIDES).select("*").in_("linked_event_id", day_ids).execute().data or []
    return [r for r in rows if r.get("vehicle_type") == "Car" and r.get("direction") in ("Inbound", "Outbound")]


def _unsure_rows(event_id: str) -> list[str]:
    """Who pressed "Ik weet het nog niet". Empty, not an error, while migration v2.55 has not been run."""
    try:
        rows = supabase.table(Tables.CAR_CALL_UNSURE).select("user_name").eq("event_id", event_id).execute().data or []
    except Exception as e:
        logger.warning("Could not read who is unsure about a car on %s: %s", event_id, e)
        return []
    return [r["user_name"] for r in rows]


def unsure_names(event_id: str) -> list[str]:
    """The members who are still undecided: said so, and have not registered a car since."""
    days = trip_days(event_id)
    drivers = {r["driver"] for r in _rides([d["id"] for d in days])}
    return sorted(name for name in _unsure_rows(event_id) if name not in drivers)


def _clear_unsure(member: str, event_id: str) -> None:
    """Somebody who has decided (a car, or no car) is no longer undecided. Never breaks the car itself."""
    try:
        supabase.table(Tables.CAR_CALL_UNSURE).delete().eq("event_id", event_id).eq("user_name", member).execute()
    except Exception as e:
        logger.warning("Could not clear %s as unsure about a car on %s: %s", member, event_id, e)


def set_unsure(member: str, event_id: str) -> str:
    """Notes that `member` does not know yet, so the organisers can see who still has to decide."""
    days = trip_days(event_id)
    if any(r["driver"] == member for r in _rides([d["id"] for d in days])):
        return "Je hebt al een auto opgegeven. Kies een ander aantal plekken, of ‘Ik neem mijn auto niet mee’."
    try:
        supabase.table(Tables.CAR_CALL_UNSURE).upsert(
            {"event_id": event_id, "user_name": member}, on_conflict="event_id,user_name",
        ).execute()
    except Exception as e:
        logger.warning("Could not note that %s is unsure about a car on %s: %s", member, event_id, e)
        raise CarCallError("Dit kan nog niet: een beheerder moet de database eerst bijwerken.")
    return "👍 Genoteerd: je weet het nog niet. Druk later op een aantal plekken, of op ‘Ik neem mijn auto niet mee’."


def counts(event_id: str) -> dict[str, Any]:
    """The people on the trip, and per day the cars that drive there and back that day."""
    days = trip_days(event_id)
    rides = _rides([d["id"] for d in days])
    people = {name for d in days for name in (d.get("participants") or [])}
    per_day = []
    for day in days:
        row: dict[str, Any] = {"date": _date_key(day["date"])}
        for way, direction in (("heen", "Inbound"), ("terug", "Outbound")):
            # One car per driver, also when they have two rides that way on one day.
            cars = {r["driver"]: r for r in rides if r["direction"] == direction and r["linked_event_id"] == day["id"]}
            row[f"{way}_cars"] = len(cars)
            row[f"{way}_seats"] = sum(r.get("total_seats") or 0 for r in cars.values())
        per_day.append(row)
    return {"people": len(people), "days": per_day, "unsure": len(unsure_names(event_id))}


def _cars(n: int, seats: int) -> str:
    return f"{n} {'auto' if n == 1 else 'auto’s'} · {seats} {'plek' if seats == 1 else 'plekken'}"


_WEEKDAYS = ("ma", "di", "wo", "do", "vr", "za", "zo")
_MONTHS = ("jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec")


def _day_name(date_key: str) -> str:
    day = datetime.strptime(date_key, "%Y-%m-%d")
    return f"{_WEEKDAYS[day.weekday()]} {day.day} {_MONTHS[day.month - 1]}"


def _car_lines(days: list[dict[str, Any]]) -> list[str]:
    if len(days) == 1:
        d = days[0]
        return [f"**Heen:** {_cars(d['heen_cars'], d['heen_seats'])}", f"**Terug:** {_cars(d['terug_cars'], d['terug_seats'])}"]
    lines = []
    for d in days:
        ways = [f"{way} {_cars(d[f'{way}_cars'], d[f'{way}_seats'])}" for way in ("heen", "terug") if d[f"{way}_cars"]]
        lines.append(f"**{_day_name(d['date'])}:** {' | '.join(ways) or 'geen auto’s'}")
    return lines


def car_message(event_name: str, c: dict[str, Any]) -> dict:
    title = escape_markdown(event_name)
    people = "1 persoon gaat" if c["people"] == 1 else f"{c['people']} mensen gaan"
    lines = [
        f"## 🚗 {title}",
        "Neem je je auto mee? Kies hieronder hoeveel plekken je hebt, **jezelf meegeteld**.",
        "",
        *_car_lines(c["days"]),
        *([f"**Weten het nog niet:** {c['unsure']}"] if c.get("unsure") else []),
        "",
        f"-# {people} mee · tijd en vertrekpunt vul je later in de app in",
    ]
    return {
        "allowed_mentions": {"parse": []},
        "content": "\n".join(lines),
        "components": [{"type": 1, "components": b} for b in _button_rows(event_id=c["event_id"])],
    }


def _button_rows(event_id: str) -> list[list[dict]]:
    seats = [
        {"type": 2, "style": 1, "label": f"{n} plekken", "custom_id": f"{PREFIX}:{event_id}:{n}"} for n in SEATS
    ]
    unsure = {"type": 2, "style": 2, "label": "Ik weet het nog niet", "custom_id": f"{PREFIX}:{event_id}:{UNSURE}"}
    drop = {"type": 2, "style": 4, "label": "Ik neem mijn auto niet mee", "custom_id": f"{PREFIX}:{event_id}:{NONE}"}
    return [seats[:5], [*seats[5:], unsure, drop]]


def message_for(event_id: str) -> dict:
    return car_message(event_title(event_id), {**counts(event_id), "event_id": event_id})


def _headers(bot_token: str) -> dict[str, str]:
    return {"Authorization": f"Bot {bot_token}"}


def post_car_call(bot_token: str, channel_id: str, event_id: str) -> None:
    """Posts the message. Raises CarCallError with a Dutch reason: the admin who pressed the button wants to know."""
    body = message_for(event_id)
    try:
        requests.post(
            f"{_DISCORD_API}/channels/{channel_id}/messages", headers=_headers(bot_token), json=body, timeout=10,
        ).raise_for_status()
    except requests.RequestException as e:
        logger.warning("Could not post the car call of %s to Discord: %s", event_id, e)
        raise CarCallError("Posten in Discord is niet gelukt. Controleer het kanaal en de rechten van de bot.")


def refresh_car_call(bot_token: str, event_id: str, channel_id: str | None, message_id: str | None) -> None:
    """Edits the message to the cars as they are now. Never raises."""
    if not (bot_token and channel_id and message_id):
        return
    try:
        requests.patch(
            f"{_DISCORD_API}/channels/{channel_id}/messages/{message_id}",
            headers=_headers(bot_token), json=message_for(event_id), timeout=10,
        ).raise_for_status()
    except Exception as e:
        logger.warning("Could not update the Discord message of the car call of %s: %s", event_id, e)


def _member_days(member: str, days: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The days `member` is signed up for, under any of their names; the whole trip when on no day."""
    rows = supabase.table(Tables.PROFILES).select("*").eq("name", member).execute().data or [{}]
    names = [member, rows[0].get("discord_username"), *(rows[0].get("aliases") or [])]
    identities = {n.lower() for n in names if n}
    return [d for d in days if any(p.lower() in identities for p in (d.get("participants") or []))] or days


def set_car(member: str, event_id: str, seats: int | None) -> str:
    """Registers, changes or removes `member`'s car on the trip, and says what happened. `seats` None removes it."""
    days = trip_days(event_id)
    mine = [r for r in _rides([d["id"] for d in days]) if r["driver"] == member]
    # A choice, either way, ends "I do not know yet".
    _clear_unsure(member, event_id)

    if seats is None:
        if not mine:
            return "Je had geen auto opgegeven."
        if any(len(r.get("passengers") or []) > 1 for r in mine):
            return "Er zitten al mensen in je auto. Haal je rit weg in de app, dan weten zij het ook."
        for r in mine:
            supabase.table(Tables.RIDES).delete().eq("id", r["id"]).execute()
        return "Je auto is weggehaald."

    for r in mine:
        if len(r.get("passengers") or []) > seats:
            return f"Er zitten al {len(r['passengers'])} mensen in je auto. Kies minstens dat aantal."
    for r in mine:
        supabase.table(Tables.RIDES).update({"total_seats": seats}).eq("id", r["id"]).execute()

    event = supabase.table(Tables.EVENTS).select("*").eq("id", event_id).execute().data[0]
    venue = event.get("location") or ""
    going = _member_days(member, days)
    # No hotel on a trip of several days: everybody drives home every night.
    daily = not event.get("is_hotel") and len(days) > 1
    if daily:
        legs = [(direction, day) for day in going for direction in ("Inbound", "Outbound")]
    else:
        legs = [("Inbound", going[0]), ("Outbound", going[-1])]
    for direction, day in legs:
        if any(r["direction"] == direction and (not daily or r["linked_event_id"] == day["id"]) for r in mine):
            continue
        # The venue on the event's side; the other end is the driver's home, which only they know.
        start, end = ("", venue) if direction == "Inbound" else (venue, "")
        supabase.table(Tables.RIDES).insert({
            "direction": direction, "vehicle_type": "Car", "driver": member,
            "departure_time": f"{_date_key(day['date'])}T{_SOMETIME}", "time_known": False,
            "start_location": start, "end_location": end or None,
            "total_seats": seats, "passengers": [member], "restaurant_drivers": [],
            "linked_event_id": day["id"],
        }).execute()
    on = f" op {' en '.join(_day_name(_date_key(d['date'])) for d in going)}" if daily else ""
    return f"✅ Je auto staat erbij met **{seats} plekken**, heen en terug{on}. Pas de tijd aan in de app als je die weet."
