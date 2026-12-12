from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

AnnouncementSeverity = Literal["info", "warning", "urgent"]


class Announcement(BaseModel):
    id: str
    message: str
    severity: AnnouncementSeverity = "info"
    active: bool = True
    dismissible: bool = True
    notify_discord: bool = False
    created_at: datetime | None = None
    created_by: str | None = None


class CreateAnnouncementRequest(BaseModel):
    message: str
    severity: AnnouncementSeverity = "info"
    dismissible: bool = True
    notify_discord: bool = False


class UpdateAnnouncementRequest(BaseModel):
    message: str | None = None
    severity: AnnouncementSeverity | None = None
    active: bool | None = None
    dismissible: bool | None = None
    notify_discord: bool | None = None
