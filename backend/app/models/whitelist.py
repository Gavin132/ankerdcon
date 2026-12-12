from __future__ import annotations


from pydantic import BaseModel, model_validator


class WhitelistEntry(BaseModel):
    id: str
    discord_id: str | None = None
    email: str | None = None
    # Gets a read-only account: can look, cannot change anything.
    viewer: bool = False
    created_at: str | None = None


class CreateWhitelistEntryRequest(BaseModel):
    discord_id: str | None = None
    email: str | None = None
    viewer: bool = False

    @model_validator(mode="after")
    def _require_one_identifier(self) -> CreateWhitelistEntryRequest:
        self.discord_id = (self.discord_id or "").strip() or None
        self.email = (self.email or "").strip().lower() or None
        if not self.discord_id and not self.email:
            raise ValueError("Geef een Discord ID of e-mailadres op.")
        return self
