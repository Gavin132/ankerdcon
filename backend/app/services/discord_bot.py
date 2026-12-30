"""
Ankerd Con — Discord bot DM service.

Sends private messages to individual users via a Discord bot token.
All functions are synchronous, fire-and-forget, and never raise —
a missing token or failed DM must never break the main API flow.

Adding a new DM type:
  1. Add the message text to app/messages.py.
  2. Write a send_* function here using _send_dm().
  3. Call it from the appropriate router or dependency.
"""

from __future__ import annotations

import time
from typing import Literal

import httpx

from app import messages
from app.core.logging import get_logger

logger = get_logger(__name__)

_DISCORD_API = "https://discord.com/api/v10"

CDN = "https://cdn.discordapp.com/"

_TIMEOUT = 5.0

_MARKDOWN_SPECIALS = set("\\*_~`|>#-[]()<")


def escape_markdown(text: object) -> str:
    """Member-written text for a bot message, shown literally.

    Without this, "[Tickets](https://phishing.example)" in a meal name turns
    into a disguised link in a DM from the bot, sent to everyone who follows
    new meals. Mentions are already off (allowed_mentions) either way.
    """
    return "".join("\\" + c if c in _MARKDOWN_SPECIALS else c for c in str(text))


def _headers(bot_token: str) -> dict[str, str]:
    return {"Authorization": f"Bot {bot_token}"}


def get_user(client: httpx.Client, bot_token: str, discord_id: str) -> httpx.Response:
    """Discord's current public details of an account, whether or not it shares a server with the bot."""
    return client.get(f"{_DISCORD_API}/users/{discord_id}", headers=_headers(bot_token))


def avatar_url(discord_id: str, avatar_hash: str) -> str:
    """Where a picture is. The same form a Discord login gives, so an unchanged picture stays the same address."""
    return f"{CDN}avatars/{discord_id}/{avatar_hash}.{'gif' if avatar_hash.startswith('a_') else 'png'}"


# What became of a DM: "closed" is somebody who does not let the bot write to them (or shares no server with it),
# "token" a bot Discord does not know, "failed" anything that may work later.
Delivery = Literal["sent", "closed", "token", "failed"]

_MAX_WAIT = 5.0


def _post(client: httpx.Client, bot_token: str, url: str, body: dict) -> httpx.Response:
    """Opening several DMs in a row runs into Discord's rate limit, which says how long to wait."""
    r = client.post(url, headers=_headers(bot_token), json=body)
    for _ in range(2):
        if r.status_code != 429:
            break
        try:
            wait = float(r.json().get("retry_after", 1))
        except (ValueError, TypeError, AttributeError):
            wait = 1.0
        if wait > _MAX_WAIT:
            break
        time.sleep(wait)
        r = client.post(url, headers=_headers(bot_token), json=body)
    return r


def _outcome(r: httpx.Response) -> Delivery:
    if r.status_code in (200, 201):
        return "sent"
    logger.warning("Discord: a DM was refused (%s): %s", r.status_code, r.text)
    return "token" if r.status_code == 401 else "closed" if r.status_code in (400, 403, 404) else "failed"


def deliver_dm(bot_token: str, discord_id: str, content: str) -> Delivery:
    """Sends a DM and says what became of it. Never raises."""
    try:
        with httpx.Client(timeout=_TIMEOUT) as client:
            channel = _post(client, bot_token, f"{_DISCORD_API}/users/@me/channels", {"recipient_id": discord_id})
            opened = _outcome(channel)
            if opened != "sent":
                return opened
            # Content includes text members typed: never let it ping anyone.
            return _outcome(_post(
                client, bot_token, f"{_DISCORD_API}/channels/{channel.json()['id']}/messages",
                {"content": content, "allowed_mentions": {"parse": []}},
            ))
    except Exception as e:
        logger.warning("Discord: sending a DM failed: %s", e)
        return "failed"


def _send_dm(bot_token: str, discord_id: str, content: str) -> None:
    """Core: the same without an answer, for messages nobody waits for."""
    if bot_token and discord_id:
        deliver_dm(bot_token, discord_id, content)


# ── Public send functions ──────────────────────────────────────────────────────

def send_dm(bot_token: str, discord_id: str, content: str) -> None:
    """Generic DM send — used by notification_service for per-category broadcasts."""
    _send_dm(bot_token, discord_id, content)


def send_welcome_dm(bot_token: str, discord_id: str, name: str) -> None:
    """Sent once on the user's first login after being whitelisted."""
    _send_dm(bot_token, discord_id, messages.DM_WELCOME.format(name=name))


def send_deactivated_dm(bot_token: str, discord_id: str) -> None:
    """Sent when an admin deactivates a user account."""
    _send_dm(bot_token, discord_id, messages.DM_DEACTIVATED)


def send_removed_dm(bot_token: str, discord_id: str) -> None:
    """Sent when an admin permanently deletes a user account."""
    _send_dm(bot_token, discord_id, messages.DM_REMOVED)
