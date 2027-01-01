"""What admins did while logged in as somebody else, for the Logboek in the admin panel.

Such a change is stored under the member's name, so this is where the app itself shows who really made it. The server log
has the same lines, also when this table cannot be written: keeping the record never stops the request.
"""
from __future__ import annotations

import re

from fastapi import Request, Response
from fastapi.concurrency import run_in_threadpool

from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger

logger = get_logger(__name__)

LOGIN = "LOGIN"
_SHOWN = 200

# Only opening something writes here too; that is not worth a line.
_NOT_WORTH_A_LINE = re.compile(r"^/api/stories/[^/]+/seen/?$")

# The first that fits wins.
_ACTIONS: tuple[tuple[str, re.Pattern[str], str], ...] = tuple(
    (method, re.compile(rf"^/api/{pattern}/?$"), text)
    for method, pattern, text in (
        ("*", r"rides/answers/[^/]+", "Hoe kom je er? ingevuld"),
        ("*", r"rides/[^/]+/claim", "Ingestapt bij een rit"),
        ("*", r"rides/[^/]+/leave", "Uitgestapt bij een rit"),
        ("*", r"rides/[^/]+/late", "Doorgegeven later te zijn voor een rit"),
        ("*", r"rides/[^/]+/remove", "Rit verwijderd"),
        ("*", r"rides/[^/]+/restaurant-driver/leave", "Auto naar een activiteit ingetrokken"),
        ("*", r"rides/[^/]+/restaurant-driver/(un)?assign", "Indeling van een auto naar een activiteit gewijzigd"),
        ("*", r"rides/[^/]+/restaurant-driver", "Auto naar een activiteit aangeboden"),
        ("*", r"calendar/[^/]+/rsvp(/bulk)?", "Aangemeld voor een evenement"),
        ("*", r"calendar/[^/]+/leave(/bulk)?", "Afgemeld voor een evenement"),
        ("*", r"calendar/[^/]+/hotel-rooms/[^/]+/assign", "In een hotelkamer gezet"),
        ("*", r"calendar/[^/]+/hotel-rooms/[^/]+/leave", "Uit een hotelkamer gehaald"),
        ("PUT", r"calendar/[^/]+/hotel-rooms/[^/]+", "Hotelkamer gewijzigd"),
        ("POST", r"calendar/[^/]+/hotel-rooms(/bulk)?", "Hotelkamer toegevoegd"),
        ("*", r"meals/[^/]+/rsvp", "Aangemeld voor een activiteit"),
        ("*", r"meals/[^/]+/cancel-rsvp", "Afgemeld voor een activiteit"),
        ("*", r"expenses/receipt(/scan)?", "Bon toegevoegd"),
        ("*", r"expenses/[^/]+/(my-share|items/[^/]+)", "Eigen deel van een uitgave ingevuld"),
        ("*", r"meetings/[^/]+/[^/]+/answer", "Antwoord op een verzamelpunt gegeven"),
        ("DELETE", r"ticket-polls/[^/]+/vote", "Ticketkeuze ingetrokken"),
        ("*", r"ticket-polls/[^/]+/vote", "Ticketkeuze ingevuld"),
        ("*", r"ticket-polls/.+", "Ticketkeuze van een evenement gewijzigd"),
        ("*", r"ride-costs/[^/]+/ask", "Ritkosten gevraagd"),
        ("*", r"ride-costs/.+", "Ritkosten gewijzigd"),
        ("DELETE", r"users/avatar", "Profielfoto verwijderd"),
        ("*", r"users/avatar", "Profielfoto gewijzigd"),
        ("DELETE", r"users/banner", "Banner verwijderd"),
        ("*", r"users/banner", "Banner gewijzigd"),
        ("*", r"users/[^/]+/location", "Locatie gedeeld"),
        ("*", r"users/me/test-notification", "Testmelding gestuurd"),
        ("*", r"users/.+", "Profiel of instellingen gewijzigd"),
        ("*", r"cosplays/images", "Cosplayfoto toegevoegd"),
        ("*", r"feedback", "Feedback gestuurd"),
        ("*", r"discord/car-call/.+", "Autobericht op Discord geplaatst"),
    )
)
_THINGS = {
    "rides": "Rit", "meals": "Activiteit", "expenses": "Uitgave", "cosplays": "Cosplay", "stories": "Foto",
    "parking": "Parkeerplek", "meetings": "Verzamelpunt",
}
_DONE = {"POST": "toegevoegd", "DELETE": "verwijderd"}


def describe(method: str, path: str) -> str:
    """What a request did, in words an admin knows. One this list does not know is shown as it was made."""
    if method == LOGIN:
        return "Ingelogd"
    for wanted, rx, text in _ACTIONS:
        if wanted in ("*", method) and rx.match(path):
            return text
    thing = _THINGS.get(path.removeprefix("/api/").split("/", 1)[0])
    return f"{thing} {_DONE.get(method, 'gewijzigd')}" if thing else f"{method} {path}"


def record(admin: str, member: str, method: str, path: str = "") -> None:
    if _NOT_WORTH_A_LINE.match(path):
        return
    try:
        supabase.table(Tables.IMPERSONATION_LOG).insert(
            {"admin_name": admin, "member_name": member, "method": method, "path": path[:300]}
        ).execute()
    except Exception as e:
        logger.error("Could not keep the impersonation record (has migration v2.58 run?): %s", e)


def latest() -> list[dict]:
    """The newest first. Raises when the table cannot be read."""
    rows = (
        supabase.table(Tables.IMPERSONATION_LOG)
        .select("id, at, admin_name, member_name, method, path")
        .order("id", desc=True).limit(_SHOWN).execute().data or []
    )
    return [{**r, "action": describe(r["method"], r["path"])} for r in rows]


def record_changes():
    """Keeps a change once it went through. `get_current_user` notes on the request who is behind it; one that was
    refused or failed changed nothing and leaves no line."""
    async def middleware(request: Request, call_next) -> Response:
        request.state.impersonation = None
        response = await call_next(request)
        who = request.state.impersonation
        if who and response.status_code < 400:
            await run_in_threadpool(record, *who, request.method, request.url.path)
        return response

    return middleware
