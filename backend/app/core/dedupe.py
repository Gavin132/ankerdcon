"""Saving the same thing twice by accident.

A save that takes long, or whose answer gets lost on a bad connection, gets pressed again, and the activity, ride or
expense was then there twice. An identical request from the same session within a minute is therefore answered with
the first one's answer instead of being carried out again; one that arrives while the first is still running waits for
it. A change or deletion in between forgets everything, so adding something again after removing it works.

In memory, so per server process; the app runs as one.
"""
from __future__ import annotations

import asyncio
import hashlib
import time

from fastapi import Request
from fastapi.responses import Response

from app.constants import API_PREFIX
from app.routes import ExpenseRoutes, MealRoutes, RideRoutes

_WINDOW_SECONDS = 60
_PATHS = frozenset(
    API_PREFIX + routes.PREFIX + routes.LIST for routes in (MealRoutes, RideRoutes, ExpenseRoutes)
)


_done: dict[str, tuple[float, int, bytes, str | None]] = {}
_busy: dict[str, asyncio.Lock] = {}


def forget_saves() -> None:
    _done.clear()
    _busy.clear()


def prevent_double_saves():
    done, busy = _done, _busy

    async def middleware(request: Request, call_next) -> Response:
        if request.method in ("PUT", "PATCH", "DELETE"):
            done.clear()
        if request.method != "POST" or request.url.path not in _PATHS:
            return await call_next(request)

        # The whole token, not what it claims: an answer is only repeated to whoever got it.
        key = hashlib.sha256(
            f"{request.headers.get('authorization', '')}\n{request.url.path}\n".encode() + await request.body()
        ).hexdigest()
        async with busy.setdefault(key, asyncio.Lock()):
            now = time.monotonic()
            for old in [k for k, entry in done.items() if now - entry[0] > _WINDOW_SECONDS]:
                done.pop(old)
                if old != key:
                    busy.pop(old, None)
            if key in done:
                _, status, content, media_type = done[key]
                return Response(content, status_code=status, media_type=media_type)
            response = await call_next(request)
            if response.status_code >= 300:
                return response
            content = b"".join([chunk async for chunk in response.body_iterator])
            done[key] = (time.monotonic(), response.status_code, content, response.headers.get("content-type"))
            return Response(content, status_code=response.status_code, headers=dict(response.headers))

    return middleware
