from __future__ import annotations


from pydantic import BaseModel, Field


class RidePassengerCost(BaseModel):
    name: str
    amount: float
    # Ticked off by the driver (migration v2.60).
    paid: bool = False


class DriverCostSheet(BaseModel):
    """Everything a driver sees for one trip: the amount they entered, who shares it with them
    (the people who went to the trip in their car) and what each of those owes."""
    trip_id: str
    driver: str
    # Everything the trip cost the driver. None while nothing is entered.
    amount: float | None = None
    # Who shares it with the driver, the driver not included, whether or not an amount is entered.
    group: list[str] = []
    passengers: list[RidePassengerCost] = []
    own_share: float | None = None
    # The driver's rides in this trip, for a heading ("2 ritten"), not for the arithmetic.
    rides: int = 0
    # The date of the last of them (YYYY-MM-DD), to order the trips.
    last_ride: str = ""
    # The link everybody pays with, and when the driver last asked for the money.
    payment_url: str | None = None
    asked_at: str | None = None


class PassengerCostLine(BaseModel):
    """What the member owes the driver they went to a trip with."""
    trip_id: str
    driver: str
    amount: float
    payment_url: str | None = None
    paid: bool = False


class RideCostOverview(BaseModel):
    """The member's ride costs across trips: as a driver (editable) and as a passenger."""
    as_driver: list[DriverCostSheet] = []
    as_passenger: list[PassengerCostLine] = []


class SetRideCostRequest(BaseModel):
    # Everything the trip cost the driver, shared by them and the people who went with them. None (or 0) means none.
    amount: float | None = Field(default=None, ge=0, le=10000)


class AskRideCostRequest(BaseModel):
    names: list[str] = Field(min_length=1, max_length=100)
    payment_url: str | None = Field(default=None, max_length=500)


class RideCostAsked(BaseModel):
    asked: list[str]


class RideCostPaidRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    paid: bool
