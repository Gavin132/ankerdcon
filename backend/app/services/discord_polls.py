"""
Ticket polls in Discord (issue 74): one message per poll in one channel, with a button per ticket.

The message shows how many picked each ticket, never who. It is edited after every vote, whether that was cast with
a button (`routers/discord_interactions.py`) or in the app. Needs DISCORD_BOT_TOKEN, DISCORD_PUBLIC_KEY and
DISCORD_POLL_CHANNEL_ID; without them nothing is posted.
"""
from typing import Any

import requests

from app.constants import Tables
from app.core.database import supabase
from app.core.logging import get_logger
from app.services.discord_bot import escape_markdown

logger = get_logger(__name__)

_DISCORD_API = "https://discord.com/api/v10"
_UNSURE = ("unsure", "Weet ik nog niet")
_MAX_MESSAGE = 2000
_BAR_WIDTH = 12


def _choices(poll: dict[str, Any]) -> list[tuple[str, str]]:
    return [(o["id"], o["label"]) for o in poll.get("options") or []] + [_UNSURE]


def _price(poll: dict[str, Any], choice: str) -> str:
    price = next((o.get("price") for o in poll.get("options") or [] if o["id"] == choice), None)
    return f" · €{price:.2f}".replace(".", ",") if price else ""


def _bar(count: int, total: int) -> str:
    filled = round(_BAR_WIDTH * count / total) if total else 0
    return "█" * filled + "░" * (_BAR_WIDTH - filled)


def _closed_message(poll: dict[str, Any], title: str) -> str:
    bought = next((label for choice, label in _choices(poll) if choice == poll.get("chosen_option")), None)
    lines = [f"## 🎟️ {title}", "**De kaartverkoop is gesloten.**"]
    if bought and poll.get("buyer"):
        lines.append(f"{escape_markdown(poll['buyer'])} heeft **{escape_markdown(bought)}** gekocht.")
    return "\n".join(lines)


def poll_message(poll: dict[str, Any], event_name: str, votes: list[dict]) -> dict:
    """The message body: the count per ticket and the buttons (five to a row, the last takes a vote back)."""
    title = escape_markdown(event_name)
    # Names in the text must never ping anybody.
    body: dict[str, Any] = {"allowed_mentions": {"parse": []}}
    state = poll.get("status", "open")
    if state == "bought":
        return body | {"content": _closed_message(poll, title), "components": []}

    lines = [f"## 🎟️ {title}", "Welk ticket wil je? Klik op een knop hieronder." if state == "open" else "**De ticket poll is gesloten.**"]
    for choice, label in _choices(poll):
        count = sum(1 for v in votes if v["choice"] == choice)
        lines += ["", f"**{escape_markdown(label)}**{_price(poll, choice)}", f"`{_bar(count, len(votes))}`  **{count}**"]
    voted = "1 stem" if len(votes) == 1 else f"{len(votes)} stemmen"
    lines += ["", f"-# {voted} · je kunt je stem nog wijzigen" if state == "open" else f"-# {voted}"]
    if state != "open":
        return body | {"content": "\n".join(lines)[:_MAX_MESSAGE], "components": []}

    buttons = [
        {"type": 2, "style": 1 if choice != _UNSURE[0] else 2, "label": label[:80], "custom_id": f"tv:{poll['id']}:{choice}"}
        for choice, label in _choices(poll)
    ]
    buttons.append({"type": 2, "style": 4, "label": "Stem intrekken", "custom_id": f"tv:{poll['id']}:none"})
    return body | {
        "content": "\n".join(lines)[:_MAX_MESSAGE],
        "components": [{"type": 1, "components": buttons[i:i + 5]} for i in range(0, len(buttons), 5)],
    }


def event_title(event_id: str) -> str:
    try:
        rows = supabase.table(Tables.EVENTS).select("event_name").eq("id", event_id).execute().data
        return (rows[0].get("event_name") if rows else "") or "het evenement"
    except Exception as e:
        logger.warning("Could not read the name of event %s: %s", event_id, e)
        return "het evenement"


def _headers(bot_token: str) -> dict[str, str]:
    return {"Authorization": f"Bot {bot_token}"}


def post_poll(bot_token: str, channel_id: str, poll: dict[str, Any]) -> None:
    """Put the poll in the channel and remember the message. Never raises: the poll exists in the app either way."""
    try:
        response = requests.post(
            f"{_DISCORD_API}/channels/{channel_id}/messages",
            headers=_headers(bot_token),
            json=poll_message(poll, event_title(poll["event_id"]), []),
            timeout=10,
        )
        response.raise_for_status()
        supabase.table(Tables.TICKET_POLLS).update(
            {"discord_channel_id": channel_id, "discord_message_id": response.json()["id"]},
        ).eq("id", poll["id"]).execute()
    except Exception as e:
        logger.warning("Could not post ticket poll %s to Discord: %s", poll.get("id"), e)


def refresh_poll(
    bot_token: str, poll_id: str, channel_id: str | None = None, message_id: str | None = None,
) -> None:
    """Edit the poll's message to match the votes as they are now. A button click says which message it was;
    otherwise it is the one remembered when posting. Never raises."""
    try:
        polls = supabase.table(Tables.TICKET_POLLS).select("*").eq("id", poll_id).execute().data
        if not polls:
            return
        poll = polls[0]
        channel_id = channel_id or poll.get("discord_channel_id")
        message_id = message_id or poll.get("discord_message_id")
        if not (bot_token and channel_id and message_id):
            return
        votes = supabase.table(Tables.TICKET_VOTES).select("choice").eq("poll_id", poll_id).execute().data or []
        response = requests.patch(
            f"{_DISCORD_API}/channels/{channel_id}/messages/{message_id}",
            headers=_headers(bot_token),
            json=poll_message(poll, event_title(poll["event_id"]), votes),
            timeout=10,
        )
        response.raise_for_status()
    except Exception as e:
        logger.warning("Could not update the Discord message of ticket poll %s: %s", poll_id, e)
