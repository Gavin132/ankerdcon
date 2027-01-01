from __future__ import annotations


from pydantic import BaseModel, Field
from app.core.validation import RequiredImageUrl


class Cosplay(BaseModel):
    id: str
    user_name: str
    character_name: str
    series: str | None = None
    notes: str | None = None
    inspo_images: list[str] = []
    linked_event_ids: list[str] = []
    created_at: str


# Inspiration images per cosplay. The form stops at this many; the API enforces
# it too so nothing else can pile on more.
MAX_INSPO_IMAGES = 3


class UpdateCosplayRequest(BaseModel):
    """Everything but who wears it."""
    character_name: str = Field(max_length=100)
    series: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=1000)
    inspo_images: list[RequiredImageUrl] = Field(default_factory=list, max_length=MAX_INSPO_IMAGES)
    linked_event_ids: list[str]


class CreateCosplayRequest(UpdateCosplayRequest):
    user_name: str
