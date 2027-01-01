from __future__ import annotations


from pydantic import BaseModel, Field


class TicketOption(BaseModel):
    """One ticket to pick, for example "Za + Zo" at 85 euro. `id` is set by the server when the vote opens."""
    id: str = ""
    label: str = Field(..., min_length=1, max_length=60)
    price: float = Field(default=0, ge=0, le=10000)


class OpenTicketPollRequest(BaseModel):
    options: list[TicketOption] = Field(..., min_length=1, max_length=8)


class EditTicketOptionsRequest(BaseModel):
    """All the tickets as they have to be: one with its `id` stays (with its votes), one without is new, one left out goes."""
    options: list[TicketOption] = Field(..., min_length=1, max_length=8)


class TicketVote(BaseModel):
    voter: str
    # An option id, or "unsure".
    choice: str


class TicketPoll(BaseModel):
    id: str
    event_id: str
    status: str
    options: list[TicketOption]
    votes: list[TicketVote] = []
    # Set once the tickets are bought.
    buyer: str | None = None
    chosen_option: str | None = None


class CastVoteRequest(BaseModel):
    # None votes for yourself; any member's name fills the vote in for them.
    user_name: str | None = None
    choice: str = Field(..., min_length=1, max_length=40)


class CloseTicketPollRequest(BaseModel):
    closed: bool


class TicketsBoughtRequest(BaseModel):
    buyer: str = Field(..., min_length=1, max_length=100)
    option_id: str = Field(..., min_length=1, max_length=40)


class TicketMark(BaseModel):
    """What an admin says by hand about one person: they have a ticket (bought it themselves, say) or they do not."""
    user_name: str
    has_ticket: bool


class SetTicketMarkRequest(BaseModel):
    user_name: str = Field(..., min_length=1, max_length=100)
    # None takes the mark away again, so the payment requests decide.
    has_ticket: bool | None = None
