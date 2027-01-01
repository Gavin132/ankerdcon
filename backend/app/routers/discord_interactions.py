# NOTE: No "from __future__ import annotations" — see routers/settlements.py
"""
The endpoint Discord calls when a button of ours is clicked (Developer Portal > General Information >
Interactions Endpoint URL). There is no session: the request is trusted because it carries Discord's signature,
and the clicker is the member whose profile has that Discord id.
"""
import json

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool

from app.config import Settings, get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.dependencies import get_admin_user
from app.routers.ticket_polls import _event_id, vote_came_too_late
from app.routes import DiscordRoutes
from app.services.discord_bot import escape_markdown
from app.services import discord_cars
from app.services.discord_polls import refresh_poll

logger = get_logger(__name__)
router = APIRouter(prefix=DiscordRoutes.PREFIX, tags=["discord"])

_PING, _COMPONENT = 1, 3
_PONG, _REPLY = 1, 4
_ONLY_YOU = 64  # message flag: shown to the clicker alone


def _verified(public_key: str, signature: str, timestamp: str, body: bytes) -> bool:
    try:
        key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(public_key))
        key.verify(bytes.fromhex(signature), timestamp.encode() + body)
        return True
    except (InvalidSignature, ValueError):
        return False


def _tell(text: str) -> dict:
    return {"type": _REPLY, "data": {"content": text, "flags": _ONLY_YOU}}


def _member_of(discord_id: str) -> tuple[dict | None, str]:
    """The member behind a Discord account, or why there is none."""
    members = supabase.table(Tables.PROFILES).select("name, is_active, is_viewer").eq("discord_id", discord_id).execute().data
    member = members[0] if members else None
    if not member or member.get("is_active") is False:
        return None, "Je Discord-account hoort niet bij een lid van Ankerd Con. Koppel Discord in de app of vraag een beheerder."
    if member.get("is_viewer"):
        return None, "Je kunt alleen meekijken, dus dit kan niet."
    return member, ""


def _car(discord_id: str, custom_id: str, saved: list[str]) -> dict:
    """The answer to someone who pressed a seats button. `saved` gets the trip's id when a car changed."""
    parts = custom_id.split(":")
    words = (discord_cars.NONE, discord_cars.UNSURE, *discord_cars.ANSWERS)
    if len(parts) != 3 or parts[0] != discord_cars.PREFIX or not (parts[2] in words or parts[2].isdigit()):
        return _tell("Deze knop werkt niet meer.")
    _, event_id, choice = parts
    seats = None if choice in words else int(choice)
    if seats is not None and seats not in discord_cars.SEATS:
        return _tell("Deze knop werkt niet meer.")
    member, problem = _member_of(discord_id)
    if member is None:
        return _tell(problem)
    try:
        text = (
            discord_cars.set_unsure(member["name"], event_id) if choice == discord_cars.UNSURE
            else discord_cars.set_answer(member["name"], event_id, choice) if choice in discord_cars.ANSWERS
            else discord_cars.set_car(member["name"], event_id, seats)
        )
    except discord_cars.CarCallError as e:
        return _tell(str(e))
    saved.append(event_id)
    return _tell(text)


def _vote(discord_id: str, custom_id: str, saved: list[str]) -> dict:
    """The answer to the clicker. `saved` gets the poll's id when a vote changed."""
    parts = custom_id.split(":")
    if len(parts) != 3 or parts[0] != "tv":
        return _tell("Deze knop werkt niet meer.")
    _, poll_id, choice = parts

    members = (
        supabase.table(Tables.PROFILES).select("name, is_active, is_viewer").eq("discord_id", discord_id).execute().data
    )
    member = members[0] if members else None
    if not member or member.get("is_active") is False:
        return _tell("Je Discord-account hoort niet bij een lid van Ankerd Con. Koppel Discord in de app of vraag een beheerder.")
    if member.get("is_viewer"):
        return _tell("Je kunt alleen meekijken, dus niet stemmen.")

    polls = supabase.table(Tables.TICKET_POLLS).select("*").eq("id", poll_id).execute().data
    if not polls:
        return _tell("Deze poll bestaat niet meer.")
    poll = polls[0]
    if poll["status"] == "bought":
        return _tell("De tickets zijn al gekocht. Je kunt niet meer stemmen.")
    if poll["status"] != "open":
        return _tell("De ticket poll is gesloten. Moet je keuze nog anders, vraag het een beheerder.")
    if choice not in {o["id"] for o in poll.get("options") or []} | {"unsure", "none"}:
        return _tell("Dat ticket staat niet in de poll.")

    votes_table = Tables.TICKET_VOTES
    if choice == "none":
        supabase.table(votes_table).delete().eq("poll_id", poll_id).eq("voter", member["name"]).execute()
    else:
        supabase.table(votes_table).upsert(
            {"poll_id": poll_id, "voter": member["name"], "choice": choice, "updated_at": "now()"},
            on_conflict="poll_id,voter",
        ).execute()
        if vote_came_too_late(poll_id, member["name"], choice):
            return _tell("De poll is net veranderd. Kies opnieuw.")

    saved.append(poll_id)
    if choice == "none":
        return _tell("Je stem is ingetrokken.")
    label = next((o["label"] for o in poll["options"] if o["id"] == choice), "Weet ik nog niet")
    return _tell(f"✅ Je stem is opgeslagen: **{escape_markdown(label)}**")


@router.post(DiscordRoutes.INTERACTIONS)
async def interactions(
    request: Request, background_tasks: BackgroundTasks, settings: Settings = Depends(get_settings),
) -> dict:
    body = await request.body()
    signature = request.headers.get("X-Signature-Ed25519", "")
    timestamp = request.headers.get("X-Signature-Timestamp", "")
    if not settings.discord_public_key or not _verified(settings.discord_public_key, signature, timestamp, body):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Ongeldige handtekening.")

    payload = json.loads(body)
    if payload.get("type") == _PING:
        return {"type": _PONG}
    if payload.get("type") != _COMPONENT:
        return _tell("Dit wordt niet ondersteund.")
    discord_id = ((payload.get("member") or {}).get("user") or payload.get("user") or {}).get("id", "")
    custom_id = (payload.get("data") or {}).get("custom_id", "")
    saved: list[str] = []
    cars = custom_id.startswith(f"{discord_cars.PREFIX}:")
    try:
        reply = await run_in_threadpool(_car if cars else _vote, discord_id, custom_id, saved)
    except Exception as e:
        logger.error("Discord button failed (%s): %s", custom_id, e)
        return _tell("Dit is niet opgeslagen. Probeer het zo nog eens.")
    # The counts follow right after: Discord wants an answer within three seconds.
    if saved:
        message = (payload.get("channel_id"), (payload.get("message") or {}).get("id"))
        task = discord_cars.refresh_car_call if cars else refresh_poll
        background_tasks.add_task(task, settings.discord_bot_token, saved[0], *message)
    return reply


@router.post(DiscordRoutes.CAR_CALL, status_code=status.HTTP_204_NO_CONTENT)
def post_car_call(trip_id: str, settings: Settings = Depends(get_settings), _: str = Depends(get_admin_user)) -> None:
    """Posts "who brings a car?" with seats buttons in the channel. A trip's id is its event's or one of its days'."""
    if not (settings.discord_bot_token and settings.discord_public_key and settings.discord_poll_channel_id):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Discord is niet ingesteld voor knoppen.")
    try:
        discord_cars.post_car_call(settings.discord_bot_token, settings.discord_poll_channel_id, _event_id(trip_id))
    except discord_cars.CarCallError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))


@router.get(DiscordRoutes.CAR_CALL_UNSURE)
def car_call_unsure(trip_id: str, _: str = Depends(get_admin_user)) -> dict:
    """Who answered "Ik weet het nog niet" on the car message and has not registered a car since."""
    try:
        return {"unsure": discord_cars.unsure_names(_event_id(trip_id))}
    except discord_cars.CarCallError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
