"""Personal messages about something you signed up for that changed: your ride, your activity.

These are not a category somebody could have switched off: it is their own seat or table. They go to everyone in it
except whoever made the change, and never about something that is already over.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

from app import messages as M
from app.config import get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.services import notification_service
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)


def is_over(when: str) -> bool:
    """Something of an earlier day: changing or clearing it away is bookkeeping, nothing to message anyone about."""
    # By the Dutch date: the server runs on UTC, so for two hours around midnight a ride would be over early or late.
    return when[:10] < datetime.now(ZoneInfo("Europe/Amsterdam")).date().isoformat()


def _minute(when: object) -> str:
    return str(when or "").replace("T", " ")[:16]


def _day(when: object) -> str:
    """"2027-01-16 09:00" as 16-01-2027."""
    parts = str(when or "")[:10].split("-")
    return "-".join(reversed(parts)) if len(parts) == 3 else str(when or "")


def _when(when: object) -> str:
    text = _minute(when)
    return f"{_day(text)} om {text[11:]}" if len(text) > 10 else _day(text)


def tell(names: list[str], actor: str, content: str, title: str) -> None:
    """One message to each of these people, except the one who did it. Never raises: it runs after the answer."""
    wanted = {n for n in names if n}
    if not wanted - {actor}:
        return
    try:
        profiles = supabase.table(Tables.PROFILES).select("id, name, discord_username, aliases").execute().data or []
    except Exception as e:
        logger.error("Change message (%s): could not look up who to tell: %s", title, e)
        return
    token = get_settings().discord_bot_token
    for row in profiles:
        # A list keeps the name somebody had when they signed up, so an older name of theirs is them too.
        theirs = {row.get("name"), row.get("discord_username"), *(row.get("aliases") or [])}
        if actor in theirs or not theirs & wanted:
            continue
        notification_service.send_personal_dm(token, row["id"], content, title)


def ride_people(ride: dict) -> list[str]:
    """Everyone in a ride: the driver, who rides along, and for a restaurant ride the people in each of its cars."""
    names = [ride.get("driver"), *(ride.get("passengers") or [])]
    for car in ride.get("restaurant_drivers") or []:
        names += [car.get("name"), *(car.get("passengers") or [])]
    return [n for n in names if n]


def ride_changed(before: dict, updates: dict, actor: str) -> None:
    """The time or the place somebody has to be at changed."""
    after = {**before, **updates}
    if is_over(str(after.get("departure_time") or "")):
        return
    # A car whose time was not known yet and now is: that is news too.
    moved = before.get("time_known") is False and after.get("time_known") is not False
    if not moved and _minute(before.get("departure_time")) == _minute(after.get("departure_time")) \
            and (before.get("start_location") or "") == (after.get("start_location") or ""):
        return
    content = M.DM_RIDE_CHANGED.format(
        driver=escape_markdown(after.get("driver") or ""),
        departure_time="tijd volgt" if after.get("time_known") is False else _when(after.get("departure_time")),
        start_location=escape_markdown(after.get("start_location") or "volgt nog"),
    )
    tell(ride_people(before), actor, content, "Rit aangepast")


def ride_deleted(ride: dict, actor: str) -> None:
    departure = str(ride.get("departure_time") or "")
    if not departure or is_over(departure):
        return
    content = M.DM_RIDE_DELETED.format(driver=escape_markdown(ride.get("driver") or ""), departure_day=_day(departure))
    tell(ride_people(ride), actor, content, "Rit verwijderd")


def ride_seat_lost(ride: dict, names: list[str], actor: str) -> None:
    """Somebody else took these people out of the car."""
    departure = str(ride.get("departure_time") or "")
    if not departure or is_over(departure):
        return
    content = M.DM_RIDE_SEAT_LOST.format(driver=escape_markdown(ride.get("driver") or ""), departure_day=_day(departure))
    tell(names, actor, content, "Je zit niet meer in de rit")


def ride_left(ride: dict, names: list[str], actor: str) -> None:
    """The driver hears who no longer comes along."""
    departure = str(ride.get("departure_time") or "")
    if ride.get("direction") == "Restaurant" or not departure or is_over(departure) or ride.get("driver") in names:
        return
    tell([ride.get("driver") or ""], actor, M.DM_RIDE_LEFT.format(
        names=escape_markdown(", ".join(names)), verb="rijdt" if len(names) == 1 else "rijden", departure_day=_day(departure),
    ), "Er rijdt iemand niet meer mee")


def activity_cars_changed(ride: dict, before: list[dict], after: list[dict], actor: str) -> None:
    """The cars to an activity, as they were and as they are: who lost their car hears it, and so does a driver who lost
    somebody. Somebody who is in another of the cars now has not lost anything."""
    departure = str(ride.get("departure_time") or "")
    if not departure or is_over(departure):
        return
    now = {c.get("name"): c.get("passengers") or [] for c in after}
    seated = {n for name, riders in now.items() for n in [name, *riders]}
    day = _day(departure)
    for car in before:
        driver = car.get("name") or ""
        riders = [p for p in car.get("passengers") or [] if p != driver]
        gone = [p for p in riders if p not in now.get(driver, [])]
        if not gone:
            continue
        template = M.DM_RIDE_SEAT_LOST if driver in now else M.DM_RIDE_DELETED
        tell([p for p in gone if p not in seated], actor, template.format(driver=escape_markdown(driver), departure_day=day),
             "Je zit niet meer in de rit" if driver in now else "Rit gaat niet door")
        if driver in now:
            tell([driver], actor, M.DM_RIDE_LEFT.format(
                names=escape_markdown(", ".join(gone)), verb="rijdt" if len(gone) == 1 else "rijden", departure_day=day,
            ), "Er rijdt iemand niet meer mee")


def _trip_link(trip_id: str) -> str:
    base = (get_settings().app_url or "").rstrip("/")
    return f"\n{base}/trips/{trip_id}" if base else ""


def event_day_added(event_name: str, names: list[str], day: str, trip_id: str, actor: str) -> None:
    """Who goes already is not signed up for the new day by itself: they have to hear that it is there."""
    if is_over(day):
        return
    tell(names, actor, M.DM_EVENT_DAY_ADDED.format(
        event_name=escape_markdown(event_name or "Het evenement"), date=_day(day), link_line=_trip_link(trip_id),
    ), "Er is een dag bij gekomen")


def _ticket(option: dict) -> str:
    price = f"{option.get('price') or 0:.2f}".replace(".", ",")
    return f"{escape_markdown(option['label'])} (€ {price})" if option.get("price") else escape_markdown(option["label"])


def ticket_options_changed(event_name: str, trip_id: str, before: list[dict], after: list[dict], votes: list[dict], actor: str) -> None:
    """Only who picked a ticket that is different now, or gone: the others have nothing to look at again."""
    now = {o["id"]: o for o in after}
    for option in before:
        new = now.get(option["id"])
        if new and _ticket(new) == _ticket(option):
            continue
        voters = [v["voter"] for v in votes if v["choice"] == option["id"]]
        text = M.DM_TICKET_OPTION_CHANGED if new else M.DM_TICKET_OPTION_GONE
        tell(voters, actor, text.format(
            event_name=escape_markdown(event_name), was=_ticket(option), now=_ticket(new) if new else "", link_line=_trip_link(trip_id),
        ), "Je ticket is aangepast" if new else "Kies een ander ticket")


def event_deleted(event_name: str, names: list[str], last_date: str, actor: str) -> None:
    if is_over(last_date):
        return
    tell(names, actor, M.DM_EVENT_DELETED.format(event_name=escape_markdown(event_name or "Het evenement")), "Evenement gaat niet door")


def event_day_gone(event_name: str, names: list[str], day: str, actor: str) -> None:
    if is_over(day):
        return
    tell(names, actor, M.DM_EVENT_DAY_GONE.format(
        event_name=escape_markdown(event_name or "Het evenement"), date=_day(day),
    ), "Een dag gaat niet door")


def event_moved(event: dict, names: list[str], first_date: str, trip_id: str, actor: str) -> None:
    if is_over(first_date):
        return
    base = (get_settings().app_url or "").rstrip("/")
    tell(names, actor, M.DM_EVENT_MOVED.format(
        event_name=escape_markdown(event.get("event_name") or "Het evenement"), date=_day(first_date),
        link_line=f"\n{base}/trips/{trip_id}" if base else "",
    ), "Evenement verplaatst")


def _departure(ride: dict) -> str:
    return "tijd volgt" if ride.get("time_known") is False else _when(ride.get("departure_time"))


def ride_replaced(ride: dict, moved: list[tuple[str, dict]], actor: str) -> None:
    """A car is gone and these people were put in another one. The rest hears that the ride is off."""
    if is_over(str(ride.get("departure_time") or "")):
        return
    names = {name for name, _ in moved}
    old_driver = escape_markdown(ride.get("driver") or "")
    day = _day(ride.get("departure_time"))
    ride_deleted({**ride, "passengers": [p for p in ride.get("passengers") or [] if p not in names]}, actor)
    per_car: dict[str, tuple[dict, list[str]]] = {}
    for name, target in moved:
        per_car.setdefault(target["id"], (target, []))[1].append(name)
    for target, riders in per_car.values():
        tell(riders, actor, M.DM_RIDE_MOVED.format(
            driver=escape_markdown(target.get("driver") or ""), old_driver=old_driver, departure_day=day,
            departure_time=_departure(target), start_location=escape_markdown(target.get("start_location") or "volgt nog"),
        ), "Je hebt een andere auto")
        tell([target.get("driver") or ""], actor, M.DM_RIDE_JOINED.format(
            names=escape_markdown(", ".join(riders)), verb="rijdt" if len(riders) == 1 else "rijden",
            departure_day=day, old_driver=old_driver,
        ), "Er rijdt iemand met je mee")


def ride_late(ride: dict, car: list[str], who: str, minutes: int) -> None:
    time = "tijd volgt" if ride.get("time_known") is False else f"om {_minute(ride.get('departure_time'))[11:]}"
    content = M.DM_RIDE_LATE.format(
        name=escape_markdown(who), minutes=minutes, driver=escape_markdown(ride.get("driver") or ""), departure_time=time,
    )
    tell(car, who, content, f"{who} is later")


def activity_changed(before: dict, updates: dict, actor: str) -> None:
    after = {**before, **updates}
    if is_over(str(after.get("time") or "")):
        return
    if _minute(before.get("time")) == _minute(after.get("time")) and (before.get("location") or "") == (after.get("location") or ""):
        return
    location = after.get("location")
    content = M.DM_MEAL_CHANGED.format(
        meal_name=escape_markdown(after.get("meal_name") or "Activiteit"),
        time=_when(after.get("time")),
        location_line=f"\n📍 {escape_markdown(location)}" if location else "",
    )
    tell(before.get("participants") or [], actor, content, "Activiteit aangepast")


def activity_deleted(meal: dict, actor: str) -> None:
    when = str(meal.get("time") or "")
    if not when or is_over(when):
        return
    content = M.DM_MEAL_DELETED.format(meal_name=escape_markdown(meal.get("meal_name") or "Activiteit"), time=_when(when))
    tell(meal.get("participants") or [], actor, content, "Activiteit gaat niet door")
