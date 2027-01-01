from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class ExpenseShare(BaseModel):
    id: str
    expense_id: str
    participant: str
    amount: float
    status: str  # pending | claimed | confirmed
    claimed_at: str | None = None
    confirmed_at: str | None = None
    # Set while (or since) the share is covered by a settle-up payment.
    settlement_id: str | None = None


class Expense(BaseModel):
    id: str
    paid_by: str
    amount: float
    currency: str
    description: str
    date: str
    created_at: str | None = None
    linked_event_id: str | None = None
    shares: list[ExpenseShare] = []
    # Everyone fills in their own amount; what nobody claims stays with the payer.
    open_split: bool = False
    # Where to pay this bill, shown to everyone who owes on it.
    payment_url: str | None = None
    # A photo of the bill and its lines, each claimed by one member at most.
    receipt_url: str | None = None
    receipt_items: list["ReceiptItem"] | None = None


class ReceiptItemInput(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=80)
    amount: float = Field(gt=0)


class ReceiptItem(ReceiptItemInput):
    claimed_by: str | None = None


class ClaimItemRequest(BaseModel):
    claim: bool


class AssignItemRequest(BaseModel):
    participant: str | None  # None: nobody's line again


class CreateExpenseShareInput(BaseModel):
    participant: str = Field(min_length=1, max_length=100)
    amount: float = Field(allow_inf_nan=False, le=1_000_000)


class CreateExpenseRequest(BaseModel):
    paid_by: str = Field(min_length=1, max_length=100)
    amount: float = Field(allow_inf_nan=False, le=1_000_000)
    currency: str = Field(default="EUR", pattern=r"^[A-Za-z]{3}$")
    description: str = Field(max_length=120)
    date: str
    # Any day of the trip the expense belongs to; the app groups by trip.
    linked_event_id: str | None = None
    shares: list[CreateExpenseShareInput] = []
    open_split: bool = False
    payment_url: str | None = Field(None, max_length=500)
    receipt_url: str | None = Field(None, max_length=500)
    # Left out on a change means: leave the lines as they are.
    receipt_items: list[ReceiptItemInput] | None = Field(None, max_length=100)

    @field_validator("currency")
    @classmethod
    def currency_in_capitals(cls, value: str) -> str:
        # "eur" and "EUR" are one currency; otherwise their open amounts would never be netted together.
        return value.upper()

    @model_validator(mode="after")
    def shares_add_up(self) -> "CreateExpenseRequest":
        # Settling up works from the share amounts, so they have to be the
        # whole bill: nothing left over, nothing counted twice.
        if self.amount <= 0:
            raise ValueError("Het bedrag moet groter dan 0 zijn.")
        if self.receipt_items:
            if not self.open_split:
                raise ValueError("Een bon met onderdelen hoort bij zelf invullen.")
            if len({i.id for i in self.receipt_items}) != len(self.receipt_items):
                raise ValueError("Een onderdeel staat dubbel op de bon.")
            if sum(round(i.amount * 100) for i in self.receipt_items) > round(self.amount * 100):
                raise ValueError("De onderdelen zijn samen meer dan het totaal.")
        if self.open_split:
            if self.shares:
                raise ValueError("Bij zelf invullen verdeel je het bedrag niet vooraf.")
            return self
        if not self.shares:
            raise ValueError("Kies wie er meebetalen.")
        if any(s.amount <= 0 for s in self.shares):
            raise ValueError("Elk aandeel moet groter dan 0 zijn.")
        if len({s.participant for s in self.shares}) != len(self.shares):
            raise ValueError("Iemand staat dubbel in de verdeling.")
        if round(sum(s.amount for s in self.shares) * 100) != round(self.amount * 100):
            raise ValueError("De verdeling telt niet op tot het bedrag.")
        return self


class SetOwnShareRequest(BaseModel):
    """What you owe on an open bill. 0 takes you off it again."""
    amount: float = Field(ge=0)


class ReopenShareRequest(BaseModel):
    # What it said on the screen.
    status: Literal["claimed", "confirmed"]
