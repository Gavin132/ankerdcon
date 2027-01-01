"""PostgREST answers at most `max-rows` (1000 by default) rows to one request, and says nothing
when it cuts a list short. Anything that must see every row (settle-up adds up shares, the
expense list shows them) reads through here instead of calling `.execute()` once."""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

PAGE = 1000


def fetch_all(build: Callable[[], Any]) -> list[dict]:
    """Every row of a query. `build` returns a fresh query each time (a builder is used up once
    `.range()` is added), with a stable `.order()` so pages do not overlap."""
    rows: list[dict] = []
    start = 0
    while True:
        page = build().range(start, start + PAGE - 1).execute().data or []
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        start += PAGE
