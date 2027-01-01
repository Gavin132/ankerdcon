from typing import Literal

from pydantic import BaseModel, Field

OpenPoint = Literal["ticket", "ride_there", "ride_back", "room", "vote", "payment"]


class RemindPerson(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    items: list[OpenPoint] = Field(..., min_length=1, max_length=6)


class RemindRequest(BaseModel):
    people: list[RemindPerson] = Field(..., min_length=1, max_length=100)


class RemindResult(BaseModel):
    # How many people got one, on Discord or as a push, and who cannot: neither of the two is on for them.
    sent: int
    unreachable: list[str]
    # Who Discord did not pass it on to (they do not allow messages from the bot, or share no server with it) and has no push.
    refused: list[str] = []
    # Why nobody could get one, in Dutch, when it is the bot and not the people.
    problem: str | None = None
