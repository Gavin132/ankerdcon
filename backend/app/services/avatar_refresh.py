"""
Ankerd Con — keeps members' Discord pictures working.

A Discord picture has its own hash in its address, and the old address stops existing
(404) once the member picks another picture. What Supabase knows about a member is from
their last login, which can be months ago, so asking Supabase again does not help: the
bot has to ask Discord itself. Runs daily and shortly after a start (main.py).
"""

from __future__ import annotations

import time
from datetime import UTC, datetime

import httpx

from app.config import get_settings
from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.services import discord_bot
from app.services.profile_merge import is_placeholder

logger = get_logger(__name__)

_TIMEOUT = 5.0
# The longest wait Discord may ask for (429) before this run gives up; the next one goes on.
_MAX_WAIT = 30.0


def _wants_refresh(profile: dict) -> bool:
    """Whose picture comes from Discord. Not a picture of their own, not a Google one, and not a
    placeholder: having a picture is part of how the app knows that somebody logged in."""
    if not profile.get("discord_id") or profile.get("avatar_custom") or is_placeholder(profile):
        return False
    url = profile.get("avatar_url")
    return not url or url.startswith(discord_bot.CDN)


def _ask_discord(client: httpx.Client, bot_token: str, discord_id: str) -> httpx.Response:
    response = discord_bot.get_user(client, bot_token, discord_id)
    if response.status_code == 429:
        wait = float(response.headers.get("Retry-After") or 1)
        if wait <= _MAX_WAIT:
            time.sleep(wait)
            response = discord_bot.get_user(client, bot_token, discord_id)
    return response


def _new_url(profile: dict, avatar_hash: str | None) -> str | None:
    """The address the profile should have. One that still works stays exactly as it is."""
    stored = profile.get("avatar_url")
    if not avatar_hash:
        # No picture on Discord. Its standard one keeps working; an old picture does not.
        return stored if stored and "/embed/" in stored else None
    if stored and f"/{avatar_hash}." in stored:
        return stored
    return discord_bot.avatar_url(profile["discord_id"], avatar_hash)


def refresh_discord_avatars() -> None:
    """Never raises: a picture is not worth a failing job."""
    bot_token = get_settings().discord_bot_token
    if not bot_token:
        return
    try:
        rows = supabase.table(Tables.PROFILES).select(
            "id, name, discord_id, discord_username, email, avatar_url, avatar_custom"
        ).execute().data or []
    except Exception as e:
        logger.warning("Avatars: could not read the profiles, the next run tries again: %s", e)
        return

    changed = 0
    with httpx.Client(timeout=_TIMEOUT) as client:
        for profile in filter(_wants_refresh, rows):
            try:
                response = _ask_discord(client, bot_token, profile["discord_id"])
                if response.status_code in (401, 403, 429):
                    logger.warning("Avatars: Discord refuses to answer (%s), stopped", response.status_code)
                    break
                if response.status_code != 200:
                    logger.info("Avatars: no answer for %s (%s)", profile["name"], response.status_code)
                    continue
                url = _new_url(profile, response.json().get("avatar"))
                update: dict = {"avatar_synced_at": datetime.now(UTC).isoformat()}
                if url != profile.get("avatar_url"):
                    update["avatar_url"] = url
                    changed += 1
                # Not over a picture they uploaded in the meantime.
                supabase.table(Tables.PROFILES).update(update).eq("id", profile["id"]).eq("avatar_custom", False).execute()
            except Exception as e:
                logger.warning("Avatars: could not refresh %s: %s", profile["name"], e)
    logger.info("Avatars: %d Discord picture(s) changed", changed)
