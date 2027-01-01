from pydantic import BaseModel, Field, model_validator
from typing import Any, Literal

# What kind of trip this is, shown at the top of its ticket card. None means
# "just a trip" (the "Reis" fallback) — not every event needs one of these.
EventType = Literal["con", "gathering", "concert"]

class CalendarEvent(BaseModel):
    id: str
    event_group_id: str | None = None
    multi_day_id: str | None = None
    # Always the event the day belongs to, so a link to it keeps working when one day is left.
    event_id: str | None = None
    event_name: str
    date: str
    has_con: bool = True
    is_hotel: bool = False
    event_type: EventType | None = None
    hotel_location: str | None = None
    hotel_location_lat: float | None = None
    hotel_location_lng: float | None = None
    hotel_location_maps_url: str | None = None
    hotel_info: str | None = None
    hotel_booking_name: str | None = None
    participants: list[str] = []
    # Info fields
    image_url: str | None = None
    description: str | None = None
    location: str | None = None
    location_lat: float | None = None
    location_lng: float | None = None
    location_maps_url: str | None = None
    website: str | None = None
    ticket_url: str | None = None
    ticket_sale_start: str | None = None
    ticket_types: list[dict] | None = None   # [{title, price}]
    locker_info: str | None = None
    parking_info: str | None = None
    special_instructions: str | None = None
    what_to_bring: str | None = None

    @model_validator(mode='before')
    @classmethod
    def clean_nulls(cls, data: Any) -> Any:
        if data.get('is_hotel') is None:
            data['is_hotel'] = False
        if data.get('has_con') is None:
            data['has_con'] = True
        if data.get('participants') is None:
            data['participants'] = []
        return data

class CalendarRsvpRequest(BaseModel):
    user_name: str


class CalendarBulkRsvpRequest(BaseModel):
    """Several names for one day at once — see rsvp_event_bulk/leave_event_bulk."""
    user_names: list[str] = Field(..., min_length=1, max_length=200)


class Event(BaseModel):
    """A trip/convention as the admin actually manages it — the real parent
    row. `CalendarEvent` above is the read-only adapter shape everything
    user-facing still consumes; this is the real schema."""
    id: str
    event_group_id: str | None = None
    event_name: str
    is_hotel: bool = False
    event_type: EventType | None = None
    hotel_location: str | None = None
    hotel_location_lat: float | None = None
    hotel_location_lng: float | None = None
    hotel_location_maps_url: str | None = None
    hotel_info: str | None = None
    hotel_booking_name: str | None = None
    image_url: str | None = None
    description: str | None = None
    location: str | None = None
    location_lat: float | None = None
    location_lng: float | None = None
    location_maps_url: str | None = None
    website: str | None = None
    ticket_url: str | None = None
    ticket_sale_start: str | None = None
    ticket_types: list[dict] | None = None
    locker_info: str | None = None
    parking_info: str | None = None
    special_instructions: str | None = None
    what_to_bring: str | None = None
    created_at: str | None = None


class EventDay(BaseModel):
    id: str
    event_id: str
    date: str
    has_con: bool = True
    participants: list[str] = []
    created_at: str | None = None

    @model_validator(mode="before")
    @classmethod
    def clean_nulls(cls, data: Any) -> Any:
        if data.get("participants") is None:
            data["participants"] = []
        if data.get("has_con") is None:
            data["has_con"] = True
        return data


class HotelRoom(BaseModel):
    id: str
    event_id: str
    name: str | None = None
    room_number: str | None = None
    floor: str | None = None
    instructions: str | None = None
    capacity: int | None = None
    occupants: list[str] = []
    created_at: str | None = None


class CreateHotelRoomRequest(BaseModel):
    name: str | None = Field(default=None, max_length=40)
    room_number: str | None = Field(default=None, max_length=30)
    floor: str | None = Field(default=None, max_length=30)
    instructions: str | None = Field(default=None, max_length=1000)
    capacity: int | None = Field(default=None, ge=1, le=20)
    occupants: list[str] = []


class RoomMove(BaseModel):
    """Somebody who was taken out of another room because they were put in this one (a person sleeps in one room)."""
    name: str
    room_id: str
    room_number: str | None = None


class HotelRoomMoves(BaseModel):
    """What a write to a room moved: who left which other room. Empty when nobody did."""
    moved: list[RoomMove] = []


class HotelRoomCreated(HotelRoom):
    moved: list[RoomMove] = []


class UpdateHotelRoomRequest(BaseModel):
    """Editing a room. A field sent as null is cleared, a field left out is kept; `occupants` replaces the whole
    list (null or left out keeps it)."""
    name: str | None = Field(default=None, max_length=40)
    room_number: str | None = Field(default=None, max_length=30)
    floor: str | None = Field(default=None, max_length=30)
    instructions: str | None = Field(default=None, max_length=1000)
    capacity: int | None = None
    occupants: list[str] | None = None

    @model_validator(mode="after")
    def _validate(self) -> "UpdateHotelRoomRequest":
        if self.capacity is not None and not 1 <= self.capacity <= 20:
            raise ValueError("Capaciteit moet tussen 1 en 20 liggen.")
        return self


MAX_ROOMS_PER_REQUEST = 100


class HotelRoomBatch(BaseModel):
    """One "10 rooms of 2 people" line in a bulk-create request."""
    count: int
    capacity: int | None = None

    @model_validator(mode="after")
    def _validate(self) -> "HotelRoomBatch":
        if not 1 <= self.count <= MAX_ROOMS_PER_REQUEST:
            raise ValueError(f"Aantal kamers moet tussen 1 en {MAX_ROOMS_PER_REQUEST} liggen.")
        if self.capacity is not None and not 1 <= self.capacity <= 20:
            raise ValueError("Capaciteit moet tussen 1 en 20 liggen.")
        return self


class BulkCreateHotelRoomsRequest(BaseModel):
    batches: list[HotelRoomBatch]

    @model_validator(mode="after")
    def _require_batches(self) -> "BulkCreateHotelRoomsRequest":
        if not self.batches:
            raise ValueError("Geef minstens één groep kamers op.")
        # The total is capped: an uncapped count
        # would let one request build millions of rows in memory.
        if sum(b.count for b in self.batches) > MAX_ROOMS_PER_REQUEST:
            raise ValueError(f"Maximaal {MAX_ROOMS_PER_REQUEST} kamers per keer.")
        return self


class HotelRoomAssignRequest(BaseModel):
    user_names: list[str]


class HotelRoomLeaveRequest(BaseModel):
    user_name: str