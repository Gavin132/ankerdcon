from __future__ import annotations

import re
from datetime import date

from pydantic import BaseModel, Field, field_validator
from app.core.names import clean_aliases, clean_name
from app.core.validation import Cost, EventDate, ImageUrl, Moment, WebUrl
from app.models.calendar import EventType


class ImpersonationLogEntry(BaseModel):
    """One thing an admin did while logged in as a member; `action` is it in words."""
    id: int
    at: str
    admin_name: str
    member_name: str
    action: str


class PlanPin(BaseModel):
    ride_id: str
    lat: float
    lng: float


class SetPlanPinRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


def _discord_id(value: str | None) -> str | None:
    """A Discord ID is a long number; a username typed here would never match a login."""
    if value is None:
        return None
    value = value.strip()
    if value and not re.fullmatch(r"\d{15,22}", value):
        raise ValueError("Een Discord ID is een nummer van 17 tot 19 cijfers, geen gebruikersnaam.")
    return value


class AdminCreateUserRequest(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    discord_id: str | None = None
    is_admin: bool = False
    is_viewer: bool = False
    aliases: list[str] | None = None

    _check_discord_id = field_validator("discord_id")(_discord_id)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        # The name ends up in file names, messages and links; no slashes or control characters, no stray spaces.
        v = clean_name(v)
        if not v or "/" in v or "\\" in v or any(ord(ch) < 32 for ch in v):
            raise ValueError("Deze naam mag geen slashes of stuurtekens bevatten.")
        return v


class MergeUserRequest(BaseModel):
    """Fold a placeholder profile (the one in the URL) into a real member."""
    target_id: str
    # A preview unless asked otherwise: nothing is moved or deleted on a request that forgot the field.
    dry_run: bool = True


class MergeUserResult(BaseModel):
    dry_run: bool
    source_name: str
    target_name: str
    # What moves, per kind (rides, meals, ...), and what is dropped instead because it would be a
    # duplicate or a payment to oneself. See app/services/profile_merge.py.
    counts: dict[str, int]
    dropped: dict[str, int]
    # The placeholder's names that become aliases of the member.
    alias_names: list[str]


class AdminUpdateUserRequest(BaseModel):
    # Only for a profile nobody has logged in to; "" takes it off again.
    discord_id: str | None = None
    hotel_room: str | None = None
    phone_number: str | None = None
    pronouns: str | None = None
    bio: str | None = None
    color: str | None = None
    is_admin: bool | None = None
    is_viewer: bool | None = None
    is_active: bool | None = None
    aliases: list[str] | None = None

    _check_discord_id = field_validator("discord_id")(_discord_id)

    @field_validator("aliases")
    @classmethod
    def _valid_aliases(cls, v: list[str] | None) -> list[str] | None:
        return v if v is None else clean_aliases(v)


class AdminUpdateRideRequest(BaseModel):
    direction: str | None = Field(default=None, max_length=20)
    vehicle_type: str | None = Field(default=None, max_length=30)
    driver: str | None = Field(default=None, max_length=100)
    departure_time: Moment | None = None
    start_location: str | None = Field(default=None, max_length=200)
    end_location: str | None = Field(default=None, max_length=200)
    total_seats: int | None = Field(default=None, ge=0, le=100)
    parking_info: str | None = Field(default=None, max_length=5000)
    maps_link: str | None = Field(default=None, max_length=1000)
    car_available: bool | None = None
    action_required: bool | None = None
    linked_event_id: str | None = None


class AdminCreateMealRequest(BaseModel):
    meal_name: str = Field(max_length=100)
    time: Moment
    location: str = Field(default="", max_length=200)
    maps_url: WebUrl = None
    cost: Cost = 0.0
    transport_needed: bool = False
    linked_event_id: str | None = None
    website: WebUrl = None
    menu_url: WebUrl = None
    description: str | None = Field(default=None, max_length=5000)
    dietary_options: str | None = Field(default=None, max_length=1000)
    parking_info: str | None = Field(default=None, max_length=5000)
    extra_notes: str | None = Field(default=None, max_length=5000)
    category_id: str | None = None


class AdminUpdateMealRequest(BaseModel):
    meal_name: str | None = Field(default=None, max_length=100)
    time: Moment | None = None
    location: str | None = Field(default=None, max_length=200)
    maps_url: WebUrl = None
    cost: Cost | None = None
    transport_needed: bool | None = None
    linked_event_id: str | None = None
    website: WebUrl = None
    menu_url: WebUrl = None
    description: str | None = Field(default=None, max_length=5000)
    dietary_options: str | None = Field(default=None, max_length=1000)
    parking_info: str | None = Field(default=None, max_length=5000)
    extra_notes: str | None = Field(default=None, max_length=5000)
    category_id: str | None = None


class TicketType(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    price: Cost = 0


class AdminCreateEventRequest(BaseModel):
    event_name: str = Field(max_length=120)
    event_group_id: str | None = None
    is_hotel: bool = False
    event_type: EventType | None = None
    hotel_location: str | None = Field(default=None, max_length=200)
    hotel_location_maps_url: WebUrl = None
    hotel_info: str | None = Field(default=None, max_length=5000)
    hotel_booking_name: str | None = Field(default=None, max_length=120)
    image_url: ImageUrl = None
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=200)
    location_maps_url: WebUrl = None
    website: WebUrl = None
    ticket_url: WebUrl = None
    ticket_sale_start: str | None = None
    ticket_types: list[TicketType] | None = Field(default=None, max_length=30)
    locker_info: str | None = Field(default=None, max_length=5000)
    parking_info: str | None = Field(default=None, max_length=5000)
    special_instructions: str | None = Field(default=None, max_length=5000)
    what_to_bring: str | None = Field(default=None, max_length=5000)


class AdminUpdateEventRequest(BaseModel):
    event_name: str | None = Field(default=None, max_length=120)
    event_group_id: str | None = None
    is_hotel: bool | None = None
    event_type: EventType | None = None
    hotel_location: str | None = Field(default=None, max_length=200)
    hotel_location_maps_url: WebUrl = None
    hotel_info: str | None = Field(default=None, max_length=5000)
    hotel_booking_name: str | None = Field(default=None, max_length=120)
    image_url: ImageUrl = None
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=200)
    location_maps_url: WebUrl = None
    website: WebUrl = None
    ticket_url: WebUrl = None
    ticket_sale_start: str | None = None
    ticket_types: list[TicketType] | None = Field(default=None, max_length=30)
    locker_info: str | None = Field(default=None, max_length=5000)
    parking_info: str | None = Field(default=None, max_length=5000)
    special_instructions: str | None = Field(default=None, max_length=5000)
    what_to_bring: str | None = Field(default=None, max_length=5000)


class CreateEventDayRequest(BaseModel):
    date: EventDate
    has_con: bool = True


class UpdateEventDayRequest(BaseModel):
    date: EventDate | None = None
    has_con: bool | None = None


class MoveEventRequest(BaseModel):
    """The new date of its first day."""
    first_date: date = Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))


class EventGroup(BaseModel):
    id: str
    name: str
    created_at: str


class CreateEventGroupRequest(BaseModel):
    name: str


class UpdateEventGroupRequest(BaseModel):
    name: str


class BulkDeleteEventsRequest(BaseModel):
    event_ids: list[str]


class BulkDeleteUsersRequest(BaseModel):
    user_ids: list[str]


class BulkDeactivateUsersRequest(BaseModel):
    user_ids: list[str]


class BulkDeleteRidesRequest(BaseModel):
    ride_ids: list[str]


class BulkDeleteMealsRequest(BaseModel):
    meal_ids: list[str]


class BulkDeleteEventGroupsRequest(BaseModel):
    group_ids: list[str]


class BulkRsvpRequest(BaseModel):
    user_names: list[str]


class BulkSetEventGroupRequest(BaseModel):
    event_ids: list[str]
    group_id: str | None = None  # None = clear group label


class AdminUpdateExpenseRequest(BaseModel):
    linked_event_id: str | None = None


class AdminSetShareStatusRequest(BaseModel):
    status: str  # pending | claimed | confirmed

    @field_validator("status")
    @classmethod
    def valid_status(cls, v: str) -> str:
        if v not in ("pending", "claimed", "confirmed"):
            raise ValueError("Status moet pending, claimed of confirmed zijn.")
        return v


class CdnObject(BaseModel):
    key: str
    url: str
    size: int
    last_modified: str
    # Which part of the app put it there, from the folder it sits in.
    kind: str  # story | cosplay | banner | badge | event-cover | upload | receipt | other
    # Who, when the database still knows (story photos, banners, cosplay images, receipts).
    owner: str | None = None


class CdnListing(BaseModel):
    total: int
    total_size: int
    capped: bool = False
    counts: dict[str, int] = {}
    # The most one zip download may hold, so the page can say so before asking.
    download_limit_bytes: int = 0
    items: list[CdnObject]
