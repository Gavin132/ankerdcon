"""A member who creates things that message other members (a ride, an activity, a bill, a meeting point) gets a
budget. The per-address limit alone lets one member send every opted-in member a message 150 times a minute with
slightly different texts."""
import time
from collections import defaultdict, deque

from fastapi import HTTPException, status

WINDOW_SECONDS = 600
MAX_PER_WINDOW = 15

_recent: dict[str, deque[float]] = defaultdict(deque)


def spend_message_budget(user: str, *, now: float | None = None) -> None:
    """Counts one message-sending action by `user`; answers 429 when they used up their budget."""
    now = time.monotonic() if now is None else now
    hits = _recent[user]
    while hits and now - hits[0] > WINDOW_SECONDS:
        hits.popleft()
    if len(hits) >= MAX_PER_WINDOW:
        wait = int(WINDOW_SECONDS - (now - hits[0])) // 60 + 1
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Je hebt veel meldingen verstuurd. Probeer het over ongeveer {wait} minuten opnieuw.",
        )
    hits.append(now)


def forget_budgets() -> None:
    _recent.clear()
