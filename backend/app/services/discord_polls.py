"""
Voting on a ticket poll from Discord (issue 74): a message with a button per ticket in one channel.

Discord calls us over HTTPS when a button is clicked (`routers/discord_interactions.py`), so no bot process has to
stay connected. Needs DISCORD_BOT_TOKEN, DISCORD_PUBLIC_KEY and DISCORD_POLL_CHANNEL_ID; without them nothing is posted.
"""
from typing import Any

import requests

from app.core.logging import get_logger
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)

_DISCORD_API = "https://discord.com/api/v10"
_UNSURE = ("unsure", "Weet ik nog niet")
_MAX_MESSAGE = 2000


def _choices(poll: dict[str, Any]) -> list[tuple[str, str]]:
    return [(o["id"], o["label"]) for o in poll.get("options") or []] + [_UNSURE]


def poll_message(poll: dict[str, Any], event_name: str, votes: list[dict]) -> dict:
    """The message body: who picked what, and the buttons (five to a row, the last takes a vote back)."""
    lines = [f"**Kaartverkoop: {escape_markdown(event_name)}**", "Welk ticket wil je? Klik hieronder."]
    for choice, label in _choices(poll):
        voters = sorted(v["voter"] for v in votes if v["choice"] == choice)
        price = next((o.get("price") for o in poll.get("options") or [] if o["id"] == choice), None)
        title = escape_markdown(label) + (f" (€{price:.2f})" if price else "")
        names = f": {', '.join(escape_markdown(n) for n in voters)}" if voters else ""
        lines.append(f"• {title} — {len(voters)}{names}")

    buttons = [
        {"type": 2, "style": 1 if choice != _UNSURE[0] else 2, "label": label[:80], "custom_id": f"tv:{poll['id']}:{choice}"}
        for choice, label in _choices(poll)
    ]
    buttons.append({"type": 2, "style": 4, "label": "Stem intrekken", "custom_id": f"tv:{poll['id']}:none"})
    return {
        "content": "\n".join(lines)[:_MAX_MESSAGE],
        "components": [{"type": 1, "components": buttons[i:i + 5]} for i in range(0, len(buttons), 5)],
        # Names in the list must never ping anybody.
        "allowed_mentions": {"parse": []},
    }


def post_poll(bot_token: str, channel_id: str, poll: dict[str, Any], event_name: str) -> None:
    """Put the poll in the channel. Never raises: the poll exists in the app either way."""
    try:
        response = requests.post(
            f"{_DISCORD_API}/channels/{channel_id}/messages",
            headers={"Authorization": f"Bot {bot_token}"},
            json=poll_message(poll, event_name, []),
            timeout=10,
        )
        response.raise_for_status()
    except Exception as e:
        logger.warning("Could not post ticket poll %s to Discord: %s", poll.get("id"), e)
