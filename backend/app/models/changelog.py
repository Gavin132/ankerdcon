from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class ChangelogEntry(BaseModel):
    id: str
    title: str
    items: list[str] = []
    released_at: str
    created_at: datetime | None = None
    created_by: str | None = None


class CreateChangelogEntryRequest(BaseModel):
    title: str
    items: list[str] = []
    released_at: str


class UpdateChangelogEntryRequest(BaseModel):
    title: str | None = None
    items: list[str] | None = None
    released_at: str | None = None
