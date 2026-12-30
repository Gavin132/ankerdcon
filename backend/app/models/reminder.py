from typing import Literal

from pydantic import BaseModel, Field

OpenPoint = Literal["ticket", "ride_there", "ride_back", "room", "payment"]


class RemindPerson(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    items: list[OpenPoint] = Field(..., min_length=1, max_length=5)


class RemindRequest(BaseModel):
    people: list[RemindPerson] = Field(..., min_length=1, max_length=100)


class RemindResult(BaseModel):
    # How many messages Discord took, and who has none: no Discord known, or messages switched off in the app.
    sent: int
    unreachable: list[str]
    # Who Discord did not pass it on to: they do not allow messages from the bot, or share no server with it.
    refused: list[str] = []
    # Why nobody could get one, in Dutch, when it is the bot and not the people.
    problem: str | None = None
