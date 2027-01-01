from pydantic import BaseModel, Field

from app.models.names import OneOrMoreNames
from app.core.validation import Cost, Moment, WebUrl
from app.models.meal_category import MealCategory


class Meal(BaseModel):
    id: str
    meal_name: str
    time: str
    location: str
    location_lat: float | None = None
    location_lng: float | None = None
    maps_url: str | None = None
    cost: float
    transport_needed: bool
    participants: list[str] = []
    linked_event_id: str | None = None
    website: str | None = None
    menu_url: str | None = None
    description: str | None = None
    dietary_options: str | None = None
    parking_info: str | None = None
    extra_notes: str | None = None
    created_by: str | None = None
    category_id: str | None = None
    # The category row itself, so the app knows what this item has without a second request.
    category: MealCategory | None = None


class CreateMealRequest(BaseModel):
    meal_name: str = Field(max_length=100)
    time: Moment
    location: str = Field(default="", max_length=200)
    maps_url: WebUrl = None
    cost: str = Field(default="", max_length=100)
    transport_needed: bool = False
    linked_event_id: str | None = None
    website: WebUrl = None
    menu_url: WebUrl = None
    description: str | None = Field(default=None, max_length=2000)
    dietary_options: str | None = Field(default=None, max_length=300)
    parking_info: str | None = Field(default=None, max_length=500)
    extra_notes: str | None = Field(default=None, max_length=1000)
    category_id: str | None = None


class UpdateMealRequest(BaseModel):
    meal_name: str | None = Field(default=None, max_length=100)
    time: Moment | None = None
    location: str | None = Field(default=None, max_length=200)
    maps_url: WebUrl = None
    cost: Cost | None = None
    transport_needed: bool | None = None
    linked_event_id: str | None = None
    website: WebUrl = None
    menu_url: WebUrl = None
    description: str | None = Field(default=None, max_length=2000)
    dietary_options: str | None = Field(default=None, max_length=300)
    parking_info: str | None = Field(default=None, max_length=500)
    extra_notes: str | None = Field(default=None, max_length=1000)
    category_id: str | None = None


class RsvpRequest(OneOrMoreNames):
    pass
