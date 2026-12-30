from typing import Literal

from pydantic import BaseModel, Field

OpenPoint = Literal["ticket", "ride_there", "ride_back", "room", "payment"]


class RemindPerson(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    items: list[OpenPoint] = Field(..., min_length=1, max_length=5)


class RemindRequest(BaseModel):
    people: list[RemindPerson] = Field(..., min_length=1, max_length=100)


class RemindResult(BaseModel):
    # How many people get a message, and who cannot be reached on Discord (never logged in, or messages switched off).
    sent: int
    unreachable: list[str]
