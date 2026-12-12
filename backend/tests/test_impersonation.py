"""The "log in as" token has its own key, so SUPABASE_JWT_SECRET no longer forges a login."""
import time

import jwt
import pytest
from fastapi import HTTPException

from app.config import Settings
from app.core import impersonation
from app.dependencies import _decode_token

SETTINGS = Settings(supabase_secret_key="service-key-" * 4, supabase_jwt_secret="legacy-jwt-secret-" * 3, _env_file=None)


def _token(key: str, iss: str | None = impersonation.ISSUER, lifetime: int = 60) -> str:
    claims = {"sub": "u1", "aud": "authenticated", "exp": int(time.time()) + lifetime}
    if iss:
        claims["iss"] = iss
    return jwt.encode(claims, key, algorithm="HS256")


def test_a_login_as_token_is_accepted():
    assert _decode_token(_token(impersonation.signing_key(SETTINGS)), SETTINGS)["sub"] == "u1"


@pytest.mark.parametrize("iss", [impersonation.ISSUER, None])
def test_the_supabase_jwt_secret_is_not_trusted(iss):
    # None = "not checked here": Supabase decides, and it refuses this once the legacy secret is revoked.
    assert _decode_token(_token(SETTINGS.supabase_jwt_secret, iss), SETTINGS) is None


def test_the_key_is_not_one_of_the_secrets_themselves():
    key = impersonation.signing_key(SETTINGS)
    assert key not in (SETTINGS.supabase_jwt_secret, SETTINGS.supabase_secret_key)
    assert key != impersonation.signing_key(SETTINGS.model_copy(update={"impersonation_secret": "other"}))


def test_an_expired_login_as_token_is_refused():
    with pytest.raises(HTTPException) as error:
        _decode_token(_token(impersonation.signing_key(SETTINGS), lifetime=-3600), SETTINGS)
    assert error.value.status_code == 401
