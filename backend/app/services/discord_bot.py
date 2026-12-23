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


def _open_dm_channel(bot_token: str, discord_id: str) -> str | None:
    """Open (or retrieve) the DM channel with a user. Returns channel_id or None."""
    try:
        with httpx.Client(timeout=_TIMEOUT) as client:
            r = client.post(
                f"{_DISCORD_API}/users/@me/channels",
                headers=_headers(bot_token),
                json={"recipient_id": discord_id},
            )
            if r.status_code == 200:
                return r.json()["id"]
            logger.warning("Discord: opening a DM failed (%s): %s", r.status_code, r.text)
    except Exception as e:
        logger.warning("Discord: opening a DM failed: %s", e)
    return None


def _send_dm(bot_token: str, discord_id: str, content: str) -> None:
    """Core: open DM channel then post content. Silently swallows all errors."""
    if not bot_token or not discord_id:
        return
    try:
        channel_id = _open_dm_channel(bot_token, discord_id)
        if not channel_id:
            return
        with httpx.Client(timeout=_TIMEOUT) as client:
            r = client.post(
                f"{_DISCORD_API}/channels/{channel_id}/messages",
                headers=_headers(bot_token),
                # Content includes text members typed — never let it ping anyone.
                json={"content": content, "allowed_mentions": {"parse": []}},
            )
            if r.status_code not in (200, 201):
                logger.warning("Discord: sending a DM failed (%s): %s", r.status_code, r.text)
    except Exception as e:
        logger.warning("Discord: sending a DM failed: %s", e)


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
