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
from app.routes import DiscordRoutes
from app.services.discord_bot import escape_markdown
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
    if poll["status"] != "open":
        return _tell("De tickets zijn al gekocht. Je kunt niet meer stemmen.")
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
    try:
        reply = await run_in_threadpool(_vote, discord_id, custom_id, saved)
    except Exception as e:
        logger.error("Discord vote failed (%s): %s", custom_id, e)
        return _tell("Je stem is niet opgeslagen. Probeer het zo nog eens.")
    # The counts follow right after: Discord wants an answer within three seconds.
    if saved:
        background_tasks.add_task(
            refresh_poll, settings.discord_bot_token, saved[0],
            payload.get("channel_id"), (payload.get("message") or {}).get("id"),
        )
    return reply
