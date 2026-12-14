from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class MeetingAnswer(BaseModel):
    user_name: str
    answer: Literal["coming", "late"]


class Meeting(BaseModel):
    id: str
    trip_id: str
    day_id: str | None = None
    meet_at: str
    place: str
    purpose: str | None = None
    created_by: str
    answers: list[MeetingAnswer] = []


class CreateMeetingRequest(BaseModel):
    day_id: str = Field(min_length=1, max_length=100)
    meet_at: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$")
    place: str = Field(min_length=1, max_length=120)
    purpose: str | None = Field(default=None, max_length=80)


class AnswerMeetingRequest(BaseModel):
    # None takes the answer back.
    answer: Literal["coming", "late"] | None
