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
    RideCostAsked,
    RideCostOverview,
    RideCostPaidRequest,
    RidePassengerCost,
    SetRideCostRequest,
)
from app.routers.settlements import valid_payment_url
from app.routes import RideCostRoutes
from app.services import change_messages
from app.services import ride_costs as calc
from app.services.discord_bot import escape_markdown
from app.services.people import current_name

logger = get_logger(__name__)
router = APIRouter(prefix=RideCostRoutes.PREFIX, tags=["ride-costs"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."
_NO_RIDES = "Je hebt geen ritten als chauffeur in deze trip."
# Asking the same person again is for tomorrow. In memory, like asking for a payment request (settlements.py).
_ASK_AGAIN_SECONDS = 24 * 3600
_asked: dict[tuple[str, str, str], tuple[float, float, str | None]] = {}  # when, how much, with which link


class _Data:
    """The rows the overview is built from, read in one go."""

    def __init__(self) -> None:
        # One person, whatever name a ride has them under.
        self.name = current_name(
            supabase.table(Tables.PROFILES).select("name, discord_username, aliases").execute().data or []
        )
        rides: list[dict[str, Any]] = supabase.table(Tables.RIDES).select("*").execute().data or []
        meals_by_id: dict[str, dict[str, Any]] = {
            m["id"]: m for m in (supabase.table(Tables.MEALS).select("*").execute().data or [])
        }
        days = supabase.table(Tables.EVENT_DAYS).select("id, event_id").execute().data or []
        # What each driver entered per (trip, driver). Older rows kept parking apart: it is all one amount now.
        self.rows: dict[tuple[str, str], dict[str, Any]] = {
            (c["trip_id"], self.name(c["driver"])): c
            for c in sorted(
                supabase.table(Tables.RIDE_COSTS).select("*").execute().data or [], key=lambda c: str(c.get("updated_at") or ""),
            )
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
        for legs in self.legs.values():
            for leg in legs:
                leg.driver = self.name(leg.driver)
                leg.people = list(dict.fromkeys(self.name(p) for p in leg.people))

    def paid(self, trip_id: str, driver: str) -> set[str]:
        """Who the driver ticked off as having paid."""
        return {self.name(n) for n in (self.rows.get((trip_id, driver)) or {}).get("paid_names") or []}

    def link(self, trip_id: str, sheet: calc.Sheet) -> str | None:
        """The driver's payment link, while it still asks for what everybody owes: with one passenger more or less it is
        another amount. A link from before migration v2.62 has no amount, and stays."""
        row = self.rows.get((trip_id, sheet.driver)) or {}
        made_for = row.get("link_amount")
        if made_for is not None and sheet.passengers and round(float(made_for), 2) != sheet.passengers[0].amount:
            return None
        return row.get("payment_url")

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
            paid = data.paid(trip_id, driver)
            if driver == me:
                mine = [leg for leg in legs if leg.driver == me]
                as_driver.append(DriverCostSheet(
                    trip_id=trip_id, driver=me, amount=sheet.amount, group=sheet.group,
                    passengers=[RidePassengerCost(name=p.name, amount=p.amount, paid=p.name in paid) for p in sheet.passengers],
                    own_share=sheet.own_share, rides=len(mine),
                    last_ride=max(leg.departure_time for leg in mine)[:10],
                    payment_url=data.link(trip_id, sheet), asked_at=row.get("asked_at"),
                ))
            else:
                for p in sheet.passengers:
                    if p.name == me:
                        as_passenger.append(PassengerCostLine(
                            trip_id=trip_id, driver=driver, amount=p.amount, payment_url=data.link(trip_id, sheet), paid=me in paid,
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
        # Entered before a rename, it stands under the name of then.
        stored = (data.rows.get((trip_id, current_user)) or {}).get("driver", current_user)
        if not body.amount:
            supabase.table(Tables.RIDE_COSTS).delete().eq("trip_id", trip_id).eq("driver", stored).execute()
        else:
            before = data.rows.get((trip_id, current_user)) or {}
            # A link asks for one amount: with another amount it would ask for the wrong one.
            stale = before.get("payment_url") and data.amounts.get((trip_id, current_user)) != round(body.amount, 2)
            if stored != current_user:
                supabase.table(Tables.RIDE_COSTS).update({"driver": current_user}).eq("trip_id", trip_id).eq("driver", stored).execute()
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


@router.put(RideCostRoutes.PAID, status_code=status.HTTP_204_NO_CONTENT)
def set_ride_cost_paid(trip_id: str, body: RideCostPaidRequest, current_user: str = Depends(get_current_user)) -> None:
    """The driver's own tick that somebody has paid. It is a note, and changes nothing under Afrekenen."""
    try:
        data = _Data()
        row = data.rows.get((trip_id, current_user))
    except Exception as e:
        logger.error("Failed to read the ride costs of %s for %s: %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not row or body.name not in {p.name for p in data.sheet(trip_id, current_user).passengers}:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deze persoon deelt niet (meer) in deze ritkosten.")
    paid = data.paid(trip_id, current_user) - {body.name} | ({body.name} if body.paid else set())
    try:
        supabase.table(Tables.RIDE_COSTS).update({"paid_names": sorted(paid)}).eq("trip_id", trip_id).eq("driver", row["driver"]).execute()
    except Exception as e:
        logger.error("Failed to tick off a ride cost of %s for %s (has migration v2.60 run?): %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(RideCostRoutes.ASK, response_model=RideCostAsked)
def ask_ride_cost(
    trip_id: str, body: AskRideCostRequest, background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user),
) -> RideCostAsked:
    """Sends the people who went with the driver what they owe, with the driver's payment link when there is one.
    Answers with who got a message: whoever heard exactly this today does not get it twice."""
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
    # Another amount, or a link that came later, is worth a second message.
    earlier = {n: _asked.get((trip_id, current_user, n)) for n in names}
    fresh = [
        n for n, said in earlier.items() if not said or said[1:] != (owed[n], link) or now - said[0] >= _ASK_AGAIN_SECONDS
    ]
    if not fresh:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Je hebt dit vandaag al gevraagd. Morgen kan het opnieuw.")
    spend_message_budget(current_user)
    # Noted before the write: a second tap arrives while that is under way.
    for name in fresh:
        _asked[(trip_id, current_user, name)] = (now, owed[name], link)
    row = data.rows[(trip_id, current_user)]
    try:
        def save(asked: dict[str, Any]) -> list[dict]:
            return (
                supabase.table(Tables.RIDE_COSTS).update(asked)
                .eq("trip_id", trip_id).eq("driver", row["driver"]).eq("total_amount", row["total_amount"]).execute().data
            )

        asked = {"payment_url": link, "asked_at": datetime.now(UTC).isoformat()}
        try:
            done = save({**asked, "link_amount": owed[names[0]] if link else None})
        except Exception as e:
            if "link_amount" not in str(e):
                raise
            done = save(asked)  # migration v2.62 has not been run yet
        if not done:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Het bedrag is net veranderd. Kijk het na en vraag het opnieuw.")
        event = _trip_name(trip_id)
    except HTTPException:
        _forget_asked(trip_id, current_user, earlier, fresh)
        raise
    except Exception as e:
        _forget_asked(trip_id, current_user, earlier, fresh)
        logger.error("Failed to save that %s asked for the ride costs of %s (has migration v2.59 run?): %s", current_user, trip_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    how = f"Betaal via {link}" if link else "Vraag hoe je het kunt overmaken. Het bedrag staat onder Financiën."
    for name in fresh:
        content = M.DM_RIDE_COST_ASKED.format(
            driver=escape_markdown(current_user), amount=f"{owed[name]:.2f}".replace(".", ","), event=escape_markdown(event), how=how,
        )
        background_tasks.add_task(change_messages.tell, [name], current_user, content, "Ritkosten")
    return RideCostAsked(asked=fresh)


def _forget_asked(trip_id: str, driver: str, earlier: dict[str, tuple | None], names: list[str]) -> None:
    for name in names:
        if earlier[name]:
            _asked[(trip_id, driver, name)] = earlier[name]
        else:
            _asked.pop((trip_id, driver, name), None)


def _trip_name(trip_id: str) -> str:
    """A trip id is the event's id, or for an event of one day that day's id."""
    day = supabase.table(Tables.EVENT_DAYS).select("event_id").eq("id", trip_id).execute().data
    event_id = day[0]["event_id"] if day else trip_id
    event = supabase.table(Tables.EVENTS).select("event_name").eq("id", event_id).execute().data
    return event[0]["event_name"] if event else "het evenement"
