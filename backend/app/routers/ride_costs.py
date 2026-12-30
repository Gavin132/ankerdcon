"""
Ride costs: what passengers owe a driver for a trip, as an overview in Financiën.

The driver enters what the trip cost them in total and the app shares it out among them and the
people who went to the trip in their car (see app/services/ride_costs.py). Nothing is booked or
paid here: it is a statement the driver can read off, and the settling happens outside the app
(a Tikkie, say).
"""
from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app import messages as M
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.core.throttle import spend_message_budget
from app.dependencies import get_current_user
from app.models.ride_cost import (
    AskRideCostRequest,
    DriverCostSheet,
    PassengerCostLine,
    RideCostOverview,
    RidePassengerCost,
    SetRideCostRequest,
)
from app.routers.settlements import valid_payment_url
from app.routes import RideCostRoutes
from app.services import change_messages
from app.services import ride_costs as calc
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)
router = APIRouter(prefix=RideCostRoutes.PREFIX, tags=["ride-costs"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_NO_RIDES = "Je hebt geen ritten als chauffeur in deze trip."
# Asking the same person again is for tomorrow. In memory, like asking for a payment request (settlements.py).
_ASK_AGAIN_SECONDS = 24 * 3600
_asked: dict[tuple[str, str, str], float] = {}


class _Data:
    """The rows the overview is built from, read in one go."""

    def __init__(self) -> None:
        rides: list[dict[str, Any]] = supabase.table(Tables.RIDES).select("*").execute().data or []
        meals_by_id: dict[str, dict[str, Any]] = {
            m["id"]: m for m in (supabase.table(Tables.MEALS).select("*").execute().data or [])
        }
        days = supabase.table(Tables.EVENT_DAYS).select("id, event_id").execute().data or []
        # What each driver entered per (trip, driver). Older rows kept parking apart: it is all one amount now.
        self.rows: dict[tuple[str, str], dict[str, Any]] = {
            (c["trip_id"], c["driver"]): c for c in (supabase.table(Tables.RIDE_COSTS).select("*").execute().data or [])
        }
        self.amounts: dict[tuple[str, str], float] = {
            key: float(c.get("total_amount") or 0) + float(c.get("parking_amount") or 0) for key, c in self.rows.items()
        }
        # A trip's id is its event's id when it has several days, else its one day's id.
        per_event: dict[str, int] = {}
        for d in days:
            per_event[d["event_id"]] = per_event.get(d["event_id"], 0) + 1
        day_to_trip = {d["id"]: (d["event_id"] if per_event[d["event_id"]] > 1 else d["id"]) for d in days}
        self.legs = calc.build_legs(rides, meals_by_id, day_to_trip)

    def sheet(self, trip_id: str, driver: str) -> calc.Sheet:
        legs = self.legs[trip_id]
        group = [person for person, pays in calc.payers(legs).items() if pays == driver]
        return calc.compute_sheet(driver, self.amounts.get((trip_id, driver)) or None, group)


def _overview(data: _Data, me: str) -> RideCostOverview:
    as_driver: list[DriverCostSheet] = []
    as_passenger: list[PassengerCostLine] = []
    for trip_id, legs in data.legs.items():
        for driver in dict.fromkeys(leg.driver for leg in legs):
            sheet = data.sheet(trip_id, driver)
            row = data.rows.get((trip_id, driver)) or {}
            if driver == me:
                mine = [leg for leg in legs if leg.driver == me]
                as_driver.append(DriverCostSheet(
                    trip_id=trip_id, driver=me, amount=sheet.amount, group=sheet.group,
                    passengers=[RidePassengerCost(name=p.name, amount=p.amount) for p in sheet.passengers],
                    own_share=sheet.own_share, rides=len(mine),
                    last_ride=max(leg.departure_time for leg in mine)[:10],
                    payment_url=row.get("payment_url"), asked_at=row.get("asked_at"),
                ))
            else:
                for p in sheet.passengers:
                    if p.name == me:
                        as_passenger.append(PassengerCostLine(
                            trip_id=trip_id, driver=driver, amount=p.amount, payment_url=row.get("payment_url"),
                        ))
    as_driver.sort(key=lambda s: s.last_ride, reverse=True)
    return RideCostOverview(as_driver=as_driver, as_passenger=as_passenger)


@router.get(RideCostRoutes.LIST, response_model=RideCostOverview)
def get_ride_costs(current_user: str = Depends(get_current_user)) -> RideCostOverview:
    try:
        return _overview(_Data(), current_user)
    except Exception as e:
        logger.error("Failed to build ride costs for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(RideCostRoutes.TRIP, status_code=status.HTTP_204_NO_CONTENT)
def set_ride_cost(trip_id: str, body: SetRideCostRequest, current_user: str = Depends(get_current_user)) -> None:
    """What the trip cost the driver, all in one. Nothing (or 0) removes the row."""
    try:
        data = _Data()
        if not any(leg.driver == current_user for leg in data.legs.get(trip_id, [])):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=_NO_RIDES)
        if not body.amount:
            supabase.table(Tables.RIDE_COSTS).delete().eq("trip_id", trip_id).eq("driver", current_user).execute()
        else:
            before = data.rows.get((trip_id, current_user)) or {}
            # A link asks for one amount: with another amount it would ask for the wrong one.
            stale = before.get("payment_url") and data.amounts.get((trip_id, current_user)) != round(body.amount, 2)
            supabase.table(Tables.RIDE_COSTS).upsert(
                {
                    "trip_id": trip_id,
                    "driver": current_user,
                    "total_amount": round(body.amount, 2),
                    "parking_amount": 0,
                    "updated_at": "now()",
                    **({"payment_url": None} if stale else {}),
                },
                on_conflict="trip_id,driver",
            ).execute()
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to save the ride cost of %s for %s: %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(RideCostRoutes.ASK, status_code=status.HTTP_204_NO_CONTENT)
def ask_ride_cost(
    trip_id: str, body: AskRideCostRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> None:
    """Sends the people who went with the driver what they owe, with the driver's payment link when there is one."""
    link = valid_payment_url(body.payment_url)
    try:
        data = _Data()
        owed = {p.name: p.amount for p in data.sheet(trip_id, current_user).passengers} if trip_id in data.legs else {}
    except Exception as e:
        logger.error("Failed to read the ride costs of %s for %s: %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    names = [n for n in dict.fromkeys(body.names) if n in owed]
    if not names:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Er is niemand om dit aan te vragen. Vul eerst in wat het rijden kostte.",
        )
    now = time.monotonic()
    # A link that came later is worth a second message.
    fresh = [
        n for n in names
        if now - _asked.get((trip_id, current_user, n), float("-inf")) >= _ASK_AGAIN_SECONDS
        or link != (data.rows.get((trip_id, current_user)) or {}).get("payment_url")
    ]
    if not fresh:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Je hebt dit vandaag al gevraagd. Morgen kan het opnieuw.")
    spend_message_budget(current_user)
    try:
        supabase.table(Tables.RIDE_COSTS).update(
            {"payment_url": link, "asked_at": datetime.now(UTC).isoformat()}
        ).eq("trip_id", trip_id).eq("driver", current_user).execute()
        event = _trip_name(trip_id)
    except Exception as e:
        logger.error("Failed to save that %s asked for the ride costs of %s (has migration v2.59 run?): %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    how = f"Betaal via {link}" if link else "Vraag hoe je het kunt overmaken. Het bedrag staat onder Financiën."
    for name in fresh:
        _asked[(trip_id, current_user, name)] = now
        content = M.DM_RIDE_COST_ASKED.format(
            driver=escape_markdown(current_user), amount=f"{owed[name]:.2f}".replace(".", ","), event=escape_markdown(event), how=how,
        )
        background_tasks.add_task(change_messages.tell, [name], current_user, content, "Ritkosten")


def _trip_name(trip_id: str) -> str:
    """A trip id is the event's id, or for an event of one day that day's id."""
    day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", trip_id).execute().data
    event_id = day[0]["event_id"] if day else trip_id
    event = supabase.table(Tables.EVENTS).select("event_name").eq("id", event_id).execute().data
    return event[0]["event_name"] if event else "het evenement"
