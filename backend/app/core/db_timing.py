"""Counts the database calls one request makes and how long they took, for the slow-request log."""
from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class DbUse:
    calls: int = 0
    seconds: float = 0.0


# One mutable object per request. Endpoints run in worker threads with a copy of the request's context,
# which still points at this same object.
_current: ContextVar[DbUse | None] = ContextVar("db_use", default=None)


def start_request() -> DbUse:
    use = DbUse()
    _current.set(use)
    return use


def record(seconds: float) -> None:
    use = _current.get()
    if use is not None:
        use.calls += 1
        use.seconds += seconds
