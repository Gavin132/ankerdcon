"""
Ankerd Con — the one Discord webhook post for the public channel.

``notify_announcement`` posts a branded embed when an admin creates an announcement
with "ook naar Discord sturen" checked. It is fire-and-forget (errors are swallowed)
and runs via FastAPI ``BackgroundTasks``. Everything else that used to post here
(new rides, meals, expenses, events, ticket sales, reminders) now only sends a DM
through notification_service, to whoever opted into that category.

Adding a new public post:
  1. Pick a colour from ``_COLORS`` (or add one).
  2. Write an ``async def notify_*`` function using ``_embed()`` + ``_post()``.
  3. Call it in the appropriate router with ``background_tasks.add_task``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

from app import messages as M

# ── Brand colour palette ───────────────────────────────────────────────────────
# Using the Ankerd sky / indigo / amber scale consistently across embed types.
_COLORS: dict[str, int] = {
    "info": 0x38BDF8,  # sky-400    – generic / fallback
}

_BOT_NAME = "Ankerd Con"
_FOOTER = {"text": "Ankerd Con"}


# ── Low-level helpers ──────────────────────────────────────────────────────────


def _embed(
    *,
    title: str,
    color: int,
    description: str | None = None,
) -> dict[str, Any]:
    embed: dict[str, Any] = {
        "title": title,
        "color": color,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "footer": _FOOTER,
    }
    if description:
        embed["description"] = description
    return embed


def _payload(*embeds: dict) -> dict[str, Any]:
    # Messages carry text members typed (meal names, descriptions). An empty
    # allowed_mentions list means "@everyone" or "<@id>" in there never pings.
    return {"username": _BOT_NAME, "embeds": list(embeds), "allowed_mentions": {"parse": []}}


async def _post(webhook_url: str, payload: dict) -> None:
    """POST to the Discord webhook. Never raises — notification failures must
    never break the main API request."""
    if not webhook_url:
        return
    async with httpx.AsyncClient(timeout=5.0) as client:
        try:
            await client.post(webhook_url, json=payload)
        except httpx.RequestError:
            pass


def _app_link(app_url: str) -> str | None:
    base = (app_url or "").rstrip("/")
    return base or None


# ── Public notification functions ──────────────────────────────────────────────


_ANNOUNCEMENT_STYLE: dict[str, tuple[str, int]] = {
    "info":    ("ℹ️", _COLORS["info"]),
    "warning": ("⚠️", 0xF59E0B),  # amber-500
    "urgent":  ("🚨", 0xE11D48),  # rose-600
}


async def notify_announcement(webhook_url: str, app_url: str, *, message: str, severity: str) -> None:
    """Posted when an admin creates an announcement with 'ook naar Discord sturen' checked."""
    icon, color = _ANNOUNCEMENT_STYLE.get(severity, _ANNOUNCEMENT_STYLE["info"])
    app_link = _app_link(app_url)
    await _post(
        webhook_url,
        _payload(
            _embed(
                title=f"{icon} Aankondiging",
                color=color,
                description=f"{message}\n\n[{M.LINK_APP_CALENDAR}]({app_link})" if app_link else message,
            )
        ),
    )


