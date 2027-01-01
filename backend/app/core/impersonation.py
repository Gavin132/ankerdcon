"""The "log in as" tokens (routers/admin.py mints them, dependencies.py accepts them): how they are signed, who is
behind one, and what they may not be used for.

They have their own key, never SUPABASE_JWT_SECRET: whoever learned that one could sign in as anybody. Nothing has to be
configured, because it is derived from the service key, which already gives its holder the whole database.
"""
from __future__ import annotations

import hashlib
import hmac
import re

import jwt

from app.config import Settings

ISSUER = "ankerd-impersonation"
# Short, because a token cannot be taken back.
LIFETIME_SECONDS = 30 * 60

# An admin helps somebody out this way: signing up, a seat in a car, an expense. What only the member may decide stays
# theirs: their payments, their name, their login, their data and which phones get their messages. The admin panel is for the admin's own account.
_THEIR_OWN: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (method, re.compile(pattern))
    for method, pattern in (
        ("write", r"^/api/settlements(/|$)"),
        ("write", r"^/api/expenses/shares/"),
        ("write", r"^/api/users/name/?$"),
        ("write", r"^/api/users/me/(link-discord|discord|deletion-request)/?$"),
        ("any", r"^/api/users/me/export/?$"),
        # The admin's own phone would get the member's messages.
        ("write", r"^/api/push(/|$)"),
        ("any", r"^/api/admin(/|$)"),
    )
)
_READS = frozenset({"GET", "HEAD", "OPTIONS"})


def acting_admin(token: str) -> str | None:
    """The admin behind a "log in as" token, or None for somebody's own login. Only for a token that has already been
    accepted: this reads it without checking the signature again."""
    try:
        claims = jwt.decode(token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return None
    if claims.get("iss") != ISSUER:
        return None
    return (claims.get("act") or {}).get("sub") or "onbekend"


def is_theirs_alone(method: str, path: str) -> bool:
    """Whether this request is one an admin may not make while logged in as somebody else."""
    writes = method not in _READS
    return any((writes or kind == "any") and rx.match(path) for kind, rx in _THEIR_OWN)


def signing_key(settings: Settings) -> str:
    """Empty when the server has neither secret, which turns "log in as" off."""
    secret = settings.impersonation_secret or settings.supabase_secret_key
    return hmac.new(secret.encode(), ISSUER.encode(), hashlib.sha256).hexdigest() if secret else ""
