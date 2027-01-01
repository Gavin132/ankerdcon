import re
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.names import RESERVED, clean_aliases, clean_name, name_key


_HEX_RE = re.compile(r"#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})")


class User(BaseModel):
    id: str
    name: str
    phone_number: str | None = None
    hotel_room: str | None = None
    live_location_ping: str | None = None
    passcode: str | None = None
    color: str | None = None
    font: str | None = None
    pronouns: str | None = None
    bio: str | None = None
    # What their car is ("Zwarte Opel Corsa") and its colour (hex), shown on their card and on their rides.
    car_description: str | None = None
    car_color: str | None = None
    banner_color: str | None = None
    banner_url: str | None = None
    banner_position: str | None = None
    discord_id: str | None = None
    discord_username: str | None = None
    avatar_url: str | None = None
    avatar_custom: bool | None = False
    is_admin: bool = False
    # Read-only: can look at everything, change nothing (see dependencies.get_current_user).
    is_viewer: bool = False
    is_active: bool = True
    is_first_login: bool = True
    # Made by an admin and never logged in to (app/services/profile_merge.py, is_placeholder).
    is_placeholder: bool = False
    onboarding_completed: bool = False
    allow_dm: bool = True
    show_greeting: bool = True
    aliases: list[str] = []
    badge_ids: list[str] = []
    notification_categories: list[str] = []
    # Only get a notification about a trip's activities and expenses when going on that trip.
    notify_own_trips_only: bool = True
    # No category notification by Discord DM or push between these two hours (0-23, Dutch time); both None: off.
    quiet_hours_start: int | None = None
    quiet_hours_end: int | None = None
    created_at: str | None = None

class UpdateNameRequest(BaseModel):
    new_name: str

    @field_validator("new_name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        v = clean_name(v)
        if len(v) < 2 or len(v) > 30:
            raise ValueError("Naam moet tussen 2 en 30 tekens zijn")
        if not re.match(r"^[\w\s\-\.]+$", v, re.UNICODE):
            raise ValueError("Naam mag alleen letters, cijfers, spaties, koppeltekens en punten bevatten")
        if name_key(v) in RESERVED:
            raise ValueError("Deze naam gebruikt de app zelf al. Kies een andere.")
        return v


class LocationPingRequest(BaseModel):
    zone: str = Field(..., min_length=1, max_length=40)
    text: str = Field("", max_length=120)
    # Optional GPS fix from the browser; both or neither.
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    accuracy: float | None = Field(None, ge=0, le=100_000)


class UpdatePreferencesRequest(BaseModel):
    color: str | None = None
    font: Literal["default", "mono", "serif", "cursive", "display"] | None = None
    bio: str | None = None
    car_description: str | None = None
    car_color: str | None = None
    banner_color: str | None = None
    banner_position: str | None = None
    pronouns: str | None = None
    phone_number: str | None = None
    aliases: list[str] | None = None
    allow_dm: bool | None = None
    show_greeting: bool | None = None
    notify_own_trips_only: bool | None = None
    notification_categories: list[str] | None = None
    quiet_hours_start: int | None = Field(None, ge=0, le=23)
    quiet_hours_end: int | None = Field(None, ge=0, le=23)
    # Switches the quiet hours off (the two hours above cannot say "none": an absent field means "leave as it is").
    quiet_hours_off: bool | None = None

    @model_validator(mode="after")
    def quiet_hours_make_a_window(self):
        if self.quiet_hours_off:
            return self
        if (self.quiet_hours_start is None) != (self.quiet_hours_end is None):
            raise ValueError("Kies een begintijd en een eindtijd voor de stille uren.")
        if self.quiet_hours_start is not None and self.quiet_hours_start == self.quiet_hours_end:
            raise ValueError("De stille uren mogen niet op hetzelfde uur beginnen en eindigen.")
        return self

    @field_validator("aliases")
    @classmethod
    def valid_aliases(cls, v: list[str] | None) -> list[str] | None:
        return v if v is None else clean_aliases(v)

    @field_validator("notification_categories")
    @classmethod
    def valid_categories(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        from app.services.notification_service import ALL_CATEGORIES
        invalid = [c for c in v if c not in ALL_CATEGORIES]
        if invalid:
            raise ValueError(f"Onbekende notificatiecategorie: {', '.join(invalid)}")
        return v

    @field_validator("color", "banner_color", "car_color")
    @classmethod
    def valid_hex(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if v and not _HEX_RE.fullmatch(v):
            raise ValueError("Kleur moet een geldig hex-formaat zijn (#rgb of #rrggbb)")
        return v

    @field_validator("bio")
    @classmethod
    def max_bio_length(cls, v: str | None) -> str | None:
        if v and len(v) > 200:
            raise ValueError("Bio mag maximaal 200 tekens bevatten")
        return v

    @field_validator("car_description")
    @classmethod
    def clean_car_description(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if len(v) > 40:
            raise ValueError("De autobeschrijving mag maximaal 40 tekens bevatten")
        return v

    @field_validator("pronouns")
    @classmethod
    def max_pronouns_length(cls, v: str | None) -> str | None:
        if v and len(v) > 40:
            raise ValueError("Voornaamwoorden mogen maximaal 40 tekens bevatten")
        return v

    @field_validator("phone_number")
    @classmethod
    def valid_phone(cls, v: str | None) -> str | None:
        if v is None:
            return None
        # Emptied, which is not the same as left out.
        if not v.strip():
            return ""
        stripped = re.sub(r"[\s\-().]", "", v.strip())
        if not re.match(r"^\+?[0-9]{7,15}$", stripped):
            raise ValueError("Voer een geldig telefoonnummer in (bijv. +31 6 12345678)")
        return v.strip()


class CompleteOnboardingRequest(BaseModel):
    pronouns: str | None = None
    bio: str | None = None
    phone_number: str | None = None
    color: str | None = None
    banner_color: str | None = None
    allow_dm: bool = True
    aliases: list[str] | None = None
    notification_categories: list[str] | None = None

    @field_validator("aliases")
    @classmethod
    def valid_aliases(cls, v: list[str] | None) -> list[str] | None:
        return v if v is None else clean_aliases(v)

    @field_validator("notification_categories")
    @classmethod
    def valid_categories(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        from app.services.notification_service import ALL_CATEGORIES
        invalid = set(v) - set(ALL_CATEGORIES)
        if invalid:
            raise ValueError(f"Onbekende notificatiecategorie(ën): {', '.join(sorted(invalid))}")
        return v

    @field_validator("color", "banner_color")
    @classmethod
    def valid_hex(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if v and not _HEX_RE.fullmatch(v):
            raise ValueError("Kleur moet een geldig hex-formaat zijn (#rgb of #rrggbb)")
        return v
