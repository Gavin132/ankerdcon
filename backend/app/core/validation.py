"""Shared validators for request models."""
from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from urllib.parse import urlparse

from pydantic import AfterValidator, Field

_WEB_SCHEMES = {"http", "https"}


def web_url(value: str | None, *, allow_site_path: bool = False) -> str | None:
    """Only http(s) links may be stored.

    These values end up as `href`/`src` in the app, and a `javascript:` or
    `data:` URL there runs code in whoever clicks it. An empty string is kept
    as-is: update endpoints use it to clear a field. `allow_site_path` also
    accepts a path on this site (`/assets/...`), for images the app ships
    itself.
    """
    if value is None:
        return None
    value = value.strip()
    if not value:
        return value
    if allow_site_path and value.startswith("/") and not value.startswith("//") and "\\" not in value:
        return value
    if ":" not in value.split("/", 1)[0]:
        value = f"https://{value}"  # a bare domain such as "www.pizzeria.nl"
    parsed = urlparse(value)
    if parsed.scheme.lower() not in _WEB_SCHEMES or not parsed.netloc:
        raise ValueError("Alleen http(s)-links zijn toegestaan.")
    return value


def _image_url(value: str | None) -> str | None:
    return web_url(value, allow_site_path=True)


_BAD_DATE = "Deze datum bestaat niet."


def _in_range(when: date) -> None:
    if not 2000 <= when.year <= 2100:
        raise ValueError(_BAD_DATE)


def _event_date(value: str) -> str:
    """"2027-05-21": a day that exists, near enough to count with."""
    try:
        _in_range(date.fromisoformat(value))
    except ValueError:
        raise ValueError(_BAD_DATE) from None
    return value


def _moment(value: str) -> str:
    """"2027-05-21T18:30": stored as typed, so only looked at here."""
    try:
        _in_range(datetime.fromisoformat(value.strip()))
    except ValueError:
        raise ValueError("Vul een geldige datum en tijd in.") from None
    return value.strip()


EventDate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$"), AfterValidator(_event_date)]
Moment = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}", max_length=35), AfterValidator(_moment)]
Cost = Annotated[float, Field(ge=0, le=100_000, allow_inf_nan=False)]

# Field types for request models: a link someone can click, and an image.
WebUrl = Annotated[str | None, AfterValidator(web_url)]
ImageUrl = Annotated[str | None, AfterValidator(_image_url)]
RequiredImageUrl = Annotated[str, AfterValidator(_image_url)]
