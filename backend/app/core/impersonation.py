"""The signing key for "log in as" tokens (routers/admin.py mints them, dependencies.py accepts them).

Its own key, never SUPABASE_JWT_SECRET: whoever learned that one could sign in as anybody. Nothing has to be
configured, because it is derived from the service key, which already gives its holder the whole database.
"""
from __future__ import annotations

import hashlib
import hmac

from app.config import Settings

ISSUER = "ankerd-impersonation"


def signing_key(settings: Settings) -> str:
    """Empty when the server has neither secret, which turns "log in as" off."""
    secret = settings.impersonation_secret or settings.supabase_secret_key
    return hmac.new(secret.encode(), ISSUER.encode(), hashlib.sha256).hexdigest() if secret else ""
