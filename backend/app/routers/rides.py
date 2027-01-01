import time
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app.config import Settings, get_settings
from app.constants import Tables
from app.core.atomic import ATTEMPTS, update_list, write_if_unchanged
from app.core.logging import get_logger
from app.core.throttle import spend_message_budget
from app.dependencies import (
    _own_names,
    act_as,
    act_for_anyone,
    act_for_anyone_bulk,
    get_current_user,
    require_owner_or_admin,
)
from app.models.rides import (
    ClaimSeatRequest,
    CreateRideRequest,
    LateRequest,
    LeaveRestaurantDriverRequest,
    RemoveRideRequest,
    RestaurantAssignRequest,
    RestaurantDriverRequest,
    SetTransportAnswerRequest,
    TransportAnswer,
    RestaurantUnassignRequest,
    Ride,
    UpdateRideRequest,
)
from app.routes import RideRoutes
from app.services import change_messages, notification_service
from app.services.discord_bot import escape_markdown
from app.services.people import current_name
from app import messages as M
from app.core.database import supabase

logger = get_logger(__name__)
router = APIRouter(prefix=RideRoutes.PREFIX, tags=["rides"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_LATE_AGAIN_SECONDS = 300
_late: dict[tuple[str, str], tuple[int, float]] = {}  # (ride, who): the minutes, and when they said so


def _current_names() -> Callable[[str], str]:
    """Signed up under an old name and in a car under the new one is one person. Without the members, as it is stored."""
    try:
        return current_name(supabase.table(Tables.PROFILES).select("name, discord_username, aliases").execute().data or [])
    except Exception as e:
        logger.warning("Ride notification: could not read the members: %s", e)
        return lambda name: name


def _day_ride_eligible_names(direction: str, linked_event_id: str | None, linked_meal_id: str | None, new_ride_id: str) -> set[str] | None:
    """Who a new ride's notification should reach: members signed up for that
    event day who don't already have a ride covering the same need — the
    same direction that day, or for a Restaurant ride, a ride to that same
    meal specifically (there being at most one Restaurant ride per meal).

    Returns None (no extra filtering — every opted-in member) when the ride
    has no day link at all, since there is then nothing to check "signed up"
    against.
    """
    if not linked_event_id:
        return None
    try:
        days = supabase.table(Tables.EVENT_DAYS).select("participants").eq("id", linked_event_id).execute().data
    except Exception as e:
        logger.error("Ride notification: failed to fetch day %s: %s", linked_event_id, e)
        return None
    if not days:
        return None
    resolve = _current_names()
    participants = {resolve(n) for n in days[0].get("participants") or []}
    if not participants:
        return set()

    try:
        query = supabase.table(Tables.RIDES).select("id, driver, passengers, restaurant_drivers").eq("direction", direction)
        query = query.eq("linked_meal_id", linked_meal_id) if direction == "Restaurant" else query.eq("linked_event_id", linked_event_id)
        others = query.execute().data or []
    except Exception as e:
        logger.error("Ride notification: failed to fetch existing rides: %s", e)
        return participants  # can't tell who's already covered — notify everyone signed up rather than no one

    covered: set[str] = set()
    for row in others:
        if row.get("id") == new_ride_id:
            continue
        covered.add(row.get("driver"))
        covered.update(row.get("passengers") or [])
        for d in row.get("restaurant_drivers") or []:
            covered.add(d.get("name"))
            covered.update(d.get("passengers") or [])

    return participants - {resolve(n) for n in covered if n}


def _notify_ride_created(settings: Settings, body: CreateRideRequest, driver: str, ride_id: str) -> None:
    """The two DB reads `_day_ride_eligible_names` needs are pure
    nice-to-have filtering, not something the response to the driver should
    wait on — done here, inside the background task, alongside the send
    itself rather than before `create_ride` returns."""
    eligible = _day_ride_eligible_names(body.direction, body.linked_event_id, body.linked_meal_id, ride_id)
    notification_service.broadcast_category_dm(
        settings.discord_bot_token,
        notification_service.NotificationCategory.RIDE_CREATED,
        M.DM_RIDE_CREATED.format(
            driver=escape_markdown(driver),
            departure_time=escape_markdown(body.departure_time),
            start_location=escape_markdown(body.start_location),
        ),
        eligible,
    )


def _get_ride_or_404(ride_id: str, fields: str = "*") -> dict:
    """Fetch a ride by ID or raise 404. Wraps DB errors as 503."""
    try:
        resp = supabase.table(Tables.RIDES).select(fields).eq("id", ride_id).execute()
    except Exception as e:
        logger.error("DB error fetching ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")
    return resp.data[0]


def _leave_other_cars(ride_id: str, driver: str, actor: str, background_tasks: BackgroundTasks) -> None:
    """Somebody who drives themselves gives up the seat they had that way that day. Never fails the new ride."""
    try:
        for _name, other, under, _drives in _seats_elsewhere(ride_id, [driver]):
            if under:
                update_list(
                    Tables.RIDES, other["id"], "passengers",
                    lambda passengers, _row, gone=set(under): [p for p in passengers if p not in gone],
                    not_found="Rit niet gevonden.",
                )
                # Or that driver waits for somebody who has their own car now.
                background_tasks.add_task(change_messages.ride_left, other, [driver], actor)
    except HTTPException as e:
        logger.warning("Could not take %s out of their other car: %s", driver, e.detail)


def _trip_event_id(trip_id: str) -> str:
    """The event a trip id belongs to: the id itself when it is an event, else the event of that day."""
    try:
        if supabase.table(Tables.EVENTS).select("id").eq("id", trip_id).execute().data:
            return trip_id
        day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", trip_id).execute().data
    except Exception as e:
        logger.error("Failed to resolve trip %s: %s", trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not day:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")
    return day[0]["event_id"]


@router.get(RideRoutes.ANSWERS, response_model=list[TransportAnswer])
def list_transport_answers(trip_id: str, _: str = Depends(get_current_user)) -> list[TransportAnswer]:
    event_id = _trip_event_id(trip_id)
    try:
        rows = (
            supabase.table(Tables.TRANSPORT_ANSWERS).select("user_name, direction, answer")
            .eq("event_id", event_id).execute().data or []
        )
    except Exception as e:
        # The migration may not have been run yet: nobody has answered then.
        logger.warning("Could not read the transport answers of %s: %s", event_id, e)
        return []
    return [TransportAnswer(**r) for r in rows]


@router.put(RideRoutes.ANSWERS, status_code=status.HTTP_204_NO_CONTENT)
def set_transport_answer(
    trip_id: str, body: SetTransportAnswerRequest, current_user: str = Depends(get_current_user),
) -> None:
    """Your own answer: nobody says for somebody else how they get there."""
    name = current_user
    event_id = _trip_event_id(trip_id)
    try:
        if body.answer is None:
            (supabase.table(Tables.TRANSPORT_ANSWERS).delete()
             .eq("event_id", event_id).eq("user_name", name).eq("direction", body.direction).execute())
        else:
            supabase.table(Tables.TRANSPORT_ANSWERS).upsert(
                {"event_id": event_id, "user_name": name, "direction": body.direction, "answer": body.answer},
                on_conflict="event_id,user_name,direction",
            ).execute()
    except Exception as e:
        logger.error("Failed to save the transport answer of %s on %s: %s", name, event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.get(RideRoutes.LIST, response_model=list[Ride])
def list_rides(
    direction: Literal["Inbound", "Outbound", "Restaurant"] | None = None,
    _: str = Depends(get_current_user),
) -> list[Ride]:
    try:
        query = supabase.table(Tables.RIDES).select("*").order("departure_time")
        if direction:
            query = query.eq("direction", direction)
        return query.execute().data
    except Exception as e:
        logger.error("Failed to list rides: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(RideRoutes.LIST, response_model=Ride)
def create_ride(
    body: CreateRideRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Ride:
    spend_message_budget(current_user)
    driver = act_as(current_user, body.driver)
    # One car per person each way on a day. A second one would also take them out of their own first car.
    if any(drives for _name, _ride, _under, drives in _seats_in_other_cars(body.model_dump(), [driver])):
        who = "Je rijdt" if driver == current_user else f"{driver} rijdt"
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"{who} die dag al die kant op. Pas die rit aan, of verwijder hem eerst.")
    new_ride = {**body.model_dump(), "driver": driver}
    # Left to the column's default when known, so ordinary rides do not depend on migration v2.47.
    if body.time_known:
        del new_ride["time_known"]
    new_ride["passengers"] = [driver] if body.vehicle_type == "Car" else []
    new_ride["restaurant_drivers"] = []

    try:
        response = supabase.table(Tables.RIDES).insert(new_ride).execute()
    except Exception as e:
        logger.error("Failed to create ride: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    ride = response.data[0]

    if body.vehicle_type == "Car" and body.direction != "Restaurant":
        _leave_other_cars(ride["id"], driver, current_user, background_tasks)

    # A registration without a time is not an offer to react to yet.
    if body.time_known:
        background_tasks.add_task(_notify_ride_created, settings, body, driver, ride["id"])
    return ride


@router.patch(RideRoutes.DETAIL, response_model=Ride)
def update_ride(
    ride_id: str,
    body: UpdateRideRequest,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Ride:
    """Lets a driver fill in or change when and where their car leaves. Admins may change anyone's."""
    # Somebody may step in while the seats go down: then it is looked at again with them in it.
    for _ in range(ATTEMPTS):
        row = _get_ride_or_404(ride_id)
        require_owner_or_admin(current_user, row.get("driver"), "Je kunt alleen je eigen rit aanpassen.")
        changes = body.model_dump(exclude_unset=True)
        if changes.get("total_seats") is None:
            changes.pop("total_seats", None)
        in_car = len(row.get("passengers") or [])
        if body.total_seats is not None and body.total_seats < in_car:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Er zitten al {in_car} mensen in deze auto, jij meegeteld. Kies minstens {in_car} plekken.",
            )
        if changes.pop("time_known", None) is False and row.get("time_known") is False:
            # Still no time: the day it stands for stays too.
            changes.pop("departure_time", None)
        elif row.get("time_known") is False:
            changes["time_known"] = True
        if "end_location" in changes:
            changes["end_location"] = (changes["end_location"] or "").strip() or None
        if "parking_info" in changes:
            changes["parking_info"] = (changes["parking_info"] or "").strip()
        # A new departure time gets its own reminder.
        if row.get("reminded_at") and "departure_time" in changes and str(row.get("departure_time", "")).replace(" ", "T")[:16] != body.departure_time:
            changes["reminded_at"] = None
        try:
            saved = write_if_unchanged(Tables.RIDES, ride_id, "passengers", row.get("passengers"), changes)
        except Exception as e:
            logger.error("Failed to update ride %s: %s", ride_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
        if saved:
            break
    else:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Er wordt net iets anders aangepast. Probeer het opnieuw.")
    background_tasks.add_task(change_messages.ride_changed, row, changes, current_user)
    return _get_ride_or_404(ride_id)


@router.delete(RideRoutes.DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def delete_ride(
    ride_id: str,
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """Lets a driver take back their own ride — e.g. the "Ik rijd" button on
    a direction that already has their ride now offers to remove it instead
    of letting them create a second one. Admins may remove anyone's."""
    row = _get_ride_or_404(ride_id)
    require_owner_or_admin(current_user, row.get("driver"), "Je kunt alleen je eigen rit verwijderen.")
    try:
        gone = supabase.table(Tables.RIDES).delete().eq("id", ride_id).execute().data
    except Exception as e:
        logger.error("Failed to delete ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    # Told from the row as it went, with whoever stepped in a moment ago. Already gone: they have been told.
    if gone:
        background_tasks.add_task(change_messages.ride_deleted, gone[0], current_user)


def _seats_elsewhere(ride_id: str, names: list[str]) -> list[tuple[str, dict, list[str], bool]]:
    """Which of `names` already sit in another car going the same way on the same day: (name, that ride, the names
    they are in it under, whether they drive it). Nobody can be in two cars at once. Restaurant cars and public
    transport are left out."""
    return _seats_in_other_cars(_get_ride_or_404(ride_id), names)


def _seats_in_other_cars(ride: dict, names: list[str]) -> list[tuple[str, dict, list[str], bool]]:
    """`_seats_elsewhere` for a ride that may not exist yet."""
    if ride.get("vehicle_type") != "Car" or ride.get("direction") == "Restaurant" or not ride.get("linked_event_id"):
        return []
    try:
        rows = (
            supabase.table(Tables.RIDES).select("id, driver, passengers, direction, departure_time")
            .eq("linked_event_id", ride["linked_event_id"]).eq("direction", ride["direction"]).eq("vehicle_type", "Car")
            .execute().data or []
        )
    except Exception as e:
        logger.error("Failed to read the other cars of ride %s: %s", ride.get("id"), e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    others = [r for r in rows if r["id"] != ride.get("id")]
    if not others:
        return []
    found = []
    for name in names:
        mine = _own_names(name) | {name}
        for r in others:
            under = [p for p in r.get("passengers") or [] if p in mine]
            drives = r.get("driver") in mine
            if under or drives:
                found.append((name, r, under, drives))
    return found


def _refuse_second_car(current_user: str, name: str, other: dict, drives: bool) -> HTTPException:
    who = "Je" if name == current_user else name
    if drives:
        detail = f"{who} rijdt zelf al die kant op. Verwijder eerst die rit."
    else:
        detail = f"{who} zit al in de auto van {other.get('driver')}. Stap daar eerst uit."
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


@router.post(RideRoutes.CLAIM, response_model=Ride)
def claim_seat(
    ride_id: str, body: ClaimSeatRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> Ride:
    names = act_for_anyone_bulk(current_user, body.names, adding=True)
    elsewhere = _seats_elsewhere(ride_id, names)
    for name, other, _under, drives in elsewhere:
        if drives or not body.switch:
            raise _refuse_second_car(current_user, name, other, drives)

    def take(passengers: list, row: dict) -> list | None:
        new = [n for n in dict.fromkeys(names) if n not in passengers]
        if not new:
            return None
        # Checked again on every retry, so two people cannot both take the last seat.
        # All of them or nobody: half a group in the car helps no one.
        if len(passengers) + len(new) > (row.get("total_seats") or 0):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Rit is vol.")
        return passengers + new

    update_list(Tables.RIDES, ride_id, "passengers", take, select="passengers, total_seats", not_found="Rit niet gevonden.")
    # Only now, with the new seat certain, so a full car never costs somebody the seat they had.
    for name, other, under, _drives in elsewhere:
        update_list(
            Tables.RIDES, other["id"], "passengers",
            lambda passengers, _row, gone=set(under): [p for p in passengers if p not in gone],
            not_found="Rit niet gevonden.",
        )
        background_tasks.add_task(change_messages.ride_left, other, [name], current_user)
    return _get_ride_or_404(ride_id)


@router.post(RideRoutes.LEAVE, response_model=Ride)
def leave_seat(
    ride_id: str, body: ClaimSeatRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> Ride:
    names = set(act_for_anyone_bulk(current_user, body.names))
    # Whoever is taken out by somebody else hears it: they would be waiting for a car that is not coming for them.
    before = _get_ride_or_404(ride_id)
    update_list(
        Tables.RIDES, ride_id, "passengers",
        lambda passengers, _row: [p for p in passengers if p not in names] if names & set(passengers) else None,
        not_found="Rit niet gevonden.",
    )
    lost = [p for p in before.get("passengers") or [] if p in names]
    # Off the list of an activity's ride is not out of a car: taking them out of that one has told them.
    if lost and before.get("direction") != "Restaurant":
        background_tasks.add_task(change_messages.ride_seat_lost, before, lost, current_user)
        # And the driver, who would wait for somebody or leave a free seat unused.
        background_tasks.add_task(change_messages.ride_left, before, lost, current_user)
    return _get_ride_or_404(ride_id)


def _same_way(ride: dict, other: dict) -> bool:
    return other.get("vehicle_type") == "Car" and all(
        other.get(k) == ride.get(k) for k in ("linked_event_id", "direction")
    )


@router.post(RideRoutes.REMOVE, status_code=status.HTTP_204_NO_CONTENT)
def remove_ride(
    ride_id: str, body: RemoveRideRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> None:
    """A driver who does not come after all: the car goes, and its passengers can go in other cars the same way that
    day in the same step. All of the moves happen or none: with a car that filled up meanwhile the ride stays."""
    ride = _get_ride_or_404(ride_id)
    require_owner_or_admin(current_user, ride.get("driver"), "Je kunt alleen je eigen rit verwijderen.")
    wanted = {m.name: m.ride_id for m in body.moves}
    targets = {target_id: _get_ride_or_404(target_id) for target_id in dict.fromkeys(wanted.values())}
    movable = ride.get("vehicle_type") == "Car" and ride.get("direction") != "Restaurant" and ride.get("linked_event_id")
    # The driver sits in their own car, possibly under an older name.
    themselves = _own_names(ride.get("driver") or "") | {ride.get("driver")}
    riders = [p for p in ride.get("passengers") or [] if p not in themselves]
    if wanted and (
        not movable or ride_id in targets or set(wanted) - set(riders)
        or not all(_same_way(ride, t) for t in targets.values())
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="De indeling is net veranderd. Open de rit opnieuw en kies nog eens.",
        )

    placed: list[tuple[str, list[str]]] = []

    def put_back() -> None:
        for target_id, names in placed:
            try:
                update_list(
                    Tables.RIDES, target_id, "passengers",
                    lambda passengers, _row, gone=set(names): [p for p in passengers if p not in gone],
                    not_found="Rit niet gevonden.",
                )
            except HTTPException as e:
                logger.error("Could not take %s out of ride %s again: %s", names, target_id, e.detail)

    try:
        for target_id, target in targets.items():
            names = [n for n, t in wanted.items() if t == target_id]
            added: list[str] = []

            def take(passengers: list, row: dict, names=names, target=target, added=added) -> list | None:
                added[:] = [n for n in names if n not in passengers]
                if len(passengers) + len(added) > (row.get("total_seats") or 0):
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"De auto van {target.get('driver')} heeft niet genoeg plek meer. Kies een andere auto.",
                    )
                return passengers + added

            update_list(Tables.RIDES, target_id, "passengers", take, select="passengers, total_seats", not_found="Rit niet gevonden.")
            placed.append((target_id, list(added)))
        # Only the car this was decided about: with somebody in or out since, they would be left behind unheard or
        # put in a car they just chose not to need.
        if not write_if_unchanged(Tables.RIDES, ride_id, "passengers", ride.get("passengers"), None):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="De indeling is net veranderd. Open de rit opnieuw en kies nog eens.",
            )
    except HTTPException:
        put_back()
        raise
    except Exception as e:
        logger.error("Failed to remove ride %s: %s", ride_id, e)
        put_back()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    background_tasks.add_task(
        change_messages.ride_replaced, ride, [(n, targets[t]) for n, t in wanted.items()], current_user,
    )


@router.post(RideRoutes.LATE, status_code=status.HTTP_204_NO_CONTENT)
def tell_late(
    ride_id: str, body: LateRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> None:
    """Tells the others in your car that you are later. Only on the day itself, or within hours of leaving: a ride at
    00:30 is the next day. Nothing is stored."""
    ride = _get_ride_or_404(ride_id)
    mine = _own_names(current_user) | {current_user}
    # To an activity there are several cars in one ride: only yours waits for you.
    cars = [[ride.get("driver"), *(ride.get("passengers") or [])]] if ride.get("direction") != "Restaurant" else [
        [c.get("name"), *(c.get("passengers") or [])] for c in ride.get("restaurant_drivers") or []
    ]
    car = next((c for c in cars if mine & set(c)), None)
    if car is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Je zit niet in deze rit.")
    local = datetime.now(ZoneInfo("Europe/Amsterdam")).replace(tzinfo=None)
    leaves = str(ride.get("departure_time") or "").replace(" ", "T")[:16]
    nearby = ((local - timedelta(hours=2)).isoformat()[:16], (local + timedelta(hours=6)).isoformat()[:16])
    if leaves[:10] != local.date().isoformat() and not nearby[0] <= leaves <= nearby[1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dit kan alleen op de dag van de rit.")
    others = [n for n in car if n and n not in mine]
    if not others:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Er zit niemand anders in deze auto.")
    # The same message again within a few minutes is a second tap.
    now = time.monotonic()
    said = _late.get((ride_id, current_user))
    if said and said[0] == body.minutes and now - said[1] < _LATE_AGAIN_SECONDS:
        return
    spend_message_budget(current_user)
    _late[(ride_id, current_user)] = (body.minutes, now)
    background_tasks.add_task(change_messages.ride_late, {**ride, "driver": car[0]}, others, current_user, body.minutes)


# ── Restaurant driver endpoints ────────────────────────────────────

def _change_cars(ride_id: str, change: Callable[[list, dict], list | None], actor: str, background_tasks: BackgroundTasks) -> None:
    """Change the cars to an activity, and tell who lost a seat or a passenger by it."""
    before, after = update_list(
        Tables.RIDES, ride_id, "restaurant_drivers", change, select="restaurant_drivers, departure_time",
        jsonb=True, not_found="Rit niet gevonden.",
    )
    background_tasks.add_task(change_messages.activity_cars_changed, before, before.get("restaurant_drivers") or [], after, actor)


@router.post(RideRoutes.RESTAURANT_DRIVER, status_code=status.HTTP_204_NO_CONTENT)
def add_restaurant_driver(ride_id: str, body: RestaurantDriverRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user)) -> None:
    user_name = act_for_anyone(current_user, body.user_name, adding=True)

    def add(drivers: list, _row: dict) -> list | None:
        if any(d.get("name") == user_name for d in drivers):
            return None
        # Out of the car they were riding along in: nobody can be in two.
        for d in drivers:
            d["passengers"] = [p for p in d.get("passengers", []) if p != user_name]
        # The driver counts as one of their own seats, so a new car with 5
        # seats starts at 1/5 rather than 0/5.
        return drivers + [{"name": user_name, "seats": body.seats, "passengers": [user_name]}]

    _change_cars(ride_id, add, current_user, background_tasks)


@router.post(RideRoutes.RESTAURANT_DRIVER_LEAVE, status_code=status.HTTP_204_NO_CONTENT)
def leave_restaurant_driver(ride_id: str, body: LeaveRestaurantDriverRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user)) -> None:
    user_name = act_for_anyone(current_user, body.user_name)
    _change_cars(ride_id, lambda drivers, _row: [d for d in drivers if d.get("name") != user_name], current_user, background_tasks)


@router.post(RideRoutes.RESTAURANT_DRIVER_ASSIGN, status_code=status.HTTP_204_NO_CONTENT)
def assign_to_driver(ride_id: str, body: RestaurantAssignRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user)) -> None:
    names = act_for_anyone_bulk(current_user, body.names, adding=True)

    def assign(drivers: list, _row: dict) -> list | None:
        target_driver = next((d for d in drivers if d.get("name") == body.driver_name), None)
        if not target_driver:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chauffeur niet gevonden.")
        new = [n for n in dict.fromkeys(names) if n not in target_driver.get("passengers", [])]
        if not new:
            return None
        # Somebody who drives cannot also ride along: their own car (and whoever is in it) has to go first.
        driving = next((d["name"] for d in drivers if d.get("name") in new and d is not target_driver), None)
        if driving:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"{driving} rijdt zelf. Haal eerst die auto weg.")
        # Checked again on every retry, so two people cannot both take the last seat of a car.
        if len(target_driver.get("passengers", [])) + len(new) > (target_driver.get("seats") or 0):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deze auto is vol.")
        # Out of whichever car they were in first.
        for d in drivers:
            d["passengers"] = [p for p in d.get("passengers", []) if p not in new]
        target_driver["passengers"] = target_driver.get("passengers", []) + new
        return drivers

    _change_cars(ride_id, assign, current_user, background_tasks)


@router.post(RideRoutes.RESTAURANT_DRIVER_UNASSIGN, status_code=status.HTTP_204_NO_CONTENT)
def unassign_from_driver(ride_id: str, body: RestaurantUnassignRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user)) -> None:
    names = set(act_for_anyone_bulk(current_user, body.names))

    def unassign(drivers: list, _row: dict) -> list | None:
        for d in drivers:
            d["passengers"] = [p for p in d.get("passengers", []) if p not in names]
        return drivers

    _change_cars(ride_id, unassign, current_user, background_tasks)
