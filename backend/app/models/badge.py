from __future__ import annotations

from pydantic import BaseModel
from app.core.validation import ImageUrl, RequiredImageUrl


class Badge(BaseModel):
    id: str
    name: str
    description: str
    image_url: str
    display_order: int = 0


class CreateBadgeRequest(BaseModel):
    name: str
    description: str
    image_url: RequiredImageUrl
    display_order: int = 0


class UpdateBadgeRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    image_url: ImageUrl = None
    display_order: int | None = None


class BadgeOrderItem(BaseModel):
    id: str
    display_order: int
