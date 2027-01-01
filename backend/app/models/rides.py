from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from app.core.validation import Moment
from app.models.names import OneOrMoreNames


class RestaurantDriver(BaseModel):
    name: str
    seats: int
    passengers: list[str] = Field(default_factory=list)


class Ride(BaseModel):
    id: str
    direction: str
    vehicle_type: str
    driver: str
    departure_time: str
    # False for a car registered before its time is known; departure_time then only says which day.
    time_known: bool = True
    start_location: str
    total_seats: int = 0
    passengers: list[str] = Field(default_factory=list)
    parking_info: str | None = ""
    end_location: str | None = None
    car_available: bool = False
    action_required: bool = False
    linked_event_id: str | None = None
    linked_meal_id: str | None = None
    restaurant_drivers: list[RestaurantDriver] = Field(default_factory=list)

    # Computed fields that the frontend expects
    seats_left: int = 0
    is_full: bool = False
    is_public_transport: bool = False

    @model_validator(mode="before")
    @classmethod
    def compute_fields(cls, data: Any) -> Any:
        passengers = data.get("passengers") or []
        data["passengers"] = passengers
        data["restaurant_drivers"] = data.get("restaurant_drivers") or []
        data["parking_info"] = data.get("parking_info") or ""
        data["end_location"] = data.get("end_location") or None

        vehicle = data.get("vehicle_type", "")
        total = data.get("total_seats", 0)

        data["is_public_transport"] = vehicle == "Public Transport"
        data["seats_left"] = max(0, total - len(passengers))
        data["is_full"] = data["seats_left"] <= 0 and not data["is_public_transport"]

        return data


class CreateRideRequest(BaseModel):
    direction: Literal["Inbound", "Outbound", "Restaurant"]
    vehicle_type: Literal["Car", "Public Transport"]
    driver: str = Field(min_length=1, max_length=100)
    departure_time: Moment = Field(pattern=r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$")
    time_known: bool = True
    start_location: str = Field(max_length=200)
    total_seats: int = Field(ge=0, le=100)
    parking_info: str | None = Field(default=None, max_length=500)
    end_location: str | None = Field(default=None, max_length=200)
    car_available: bool = False
    action_required: bool = False
    linked_event_id: str | None = None
    linked_meal_id: str | None = None

    @model_validator(mode="after")
    def start_known_with_time(self) -> CreateRideRequest:
        # Only a car whose time is still open may also leave open where it starts.
        if self.time_known and not self.start_location.strip():
            raise ValueError("Vul een vertrekpunt in.")
        return self


class UpdateRideRequest(BaseModel):
    """What a driver fills in later, or changes."""
    departure_time: Moment = Field(pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
    start_location: str = Field(min_length=1, max_length=200)
    # Left out: the car keeps the seats it has. The driver counts as one.
    total_seats: int | None = Field(default=None, ge=1, le=100)
    # Left out: they stay as they are. Empty clears them.
    end_location: str | None = Field(default=None, max_length=200)
    parking_info: str | None = Field(default=None, max_length=500)
    # False: only the place or the seats are filled in, the time still follows.
    time_known: bool | None = None


class ClaimSeatRequest(OneOrMoreNames):
    # Get out of the car they already sit in for this direction and day, instead of being refused.
    switch: bool = False


class LateRequest(BaseModel):
    minutes: int = Field(ge=5, le=120)


class SeatMove(BaseModel):
    """A passenger of a car that is taken away, and the car they go in instead."""
    name: str = Field(min_length=1, max_length=100)
    ride_id: str = Field(min_length=1, max_length=64)


class RemoveRideRequest(BaseModel):
    moves: list[SeatMove] = Field(default_factory=list, max_length=100)


class RestaurantDriverRequest(BaseModel):
    user_name: str = Field(min_length=1, max_length=100)
    seats: int = Field(ge=0, le=100)


class LeaveRestaurantDriverRequest(BaseModel):
    user_name: str = Field(min_length=1, max_length=100)


class RestaurantAssignRequest(OneOrMoreNames):
    driver_name: str = Field(min_length=1, max_length=100)


class RestaurantUnassignRequest(OneOrMoreNames):
    pass


class TransportAnswer(BaseModel):
    """What a member says about getting somewhere when they are in no car: looking for a lift, or arranging it
    themselves. Said once per trip and direction."""
    user_name: str
    direction: Literal["Inbound", "Outbound"]
    answer: Literal["lift", "self"]


class SetTransportAnswerRequest(BaseModel):
    direction: Literal["Inbound", "Outbound"]
    # None takes the answer back.
    answer: Literal["lift", "self"] | None = None
