"""The "log in as" token has its own key, so SUPABASE_JWT_SECRET no longer forges a login."""
import time

import jwt
import pytest
from fastapi import Depends, FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import dependencies as deps
from app.config import Settings, get_settings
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


def test_the_token_names_the_admin_and_is_short(monkeypatch):
    from types import SimpleNamespace

    from app.routers import admin

    class Profiles:
        def __getattr__(self, _name):
            return lambda *_: self

        def execute(self):
            return SimpleNamespace(data=[{"id": "u1", "name": "Sam", "is_active": True, "is_admin": False}])

    monkeypatch.setattr(admin, "supabase", Profiles())
    token = admin.admin_impersonate_user("u1", "Gavin", SETTINGS)["access_token"]
    claims = _decode_token(token, SETTINGS)
    assert impersonation.acting_admin(token) == "Gavin"
    assert claims["sub"] == "u1" and claims["exp"] - claims["iat"] == 30 * 60


# ── What an admin may not do as somebody else ─────────────────────────────────

@pytest.mark.parametrize(("method", "path"), [
    ("POST", "/api/settlements/"),              # a payment request in their name
    ("POST", "/api/settlements"),
    ("POST", "/api/settlements/ask"),
    ("POST", "/api/settlements/s1/confirm"),
    ("DELETE", "/api/settlements/s1"),
    ("POST", "/api/expenses/shares/x/confirm"),
    ("PATCH", "/api/users/name"),
    ("POST", "/api/users/me/link-discord"),
    ("DELETE", "/api/users/me/discord"),
    ("POST", "/api/users/me/deletion-request"),
    ("GET", "/api/users/me/export"),
    ("GET", "/api/admin/users"),
])
def test_what_stays_the_members_own(method, path):
    assert impersonation.is_theirs_alone(method, path)


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/api/settlements/"),
    ("POST", "/api/rides/r1/claim"),
    ("POST", "/api/calendar/d1/rsvp"),
    ("POST", "/api/expenses/"),
    ("PUT", "/api/users/preferences"),
    ("GET", "/api/users/me"),
])
def test_what_an_admin_may_help_with(method, path):
    assert not impersonation.is_theirs_alone(method, path)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(deps, "_authenticate", lambda _credentials, _settings: "Sam")
    monkeypatch.setattr(deps, "_is_viewer", lambda _name: False)
    logged = []
    monkeypatch.setattr(deps.logger, "warning", lambda text, *args: logged.append(text % args))
    app = FastAPI()
    app.dependency_overrides[get_settings] = lambda: SETTINGS
    for path in ("/api/settlements/", "/api/rides/"):
        app.post(path)(lambda user=Depends(deps.get_current_user): user)
    test_client = TestClient(app)
    test_client.logged = logged
    return test_client


def _post(client, path, **claims):
    token = jwt.encode({"sub": "u1", "exp": int(time.time()) + 60, **claims}, "k" * 40, algorithm="HS256")
    return client.post(path, headers={"Authorization": f"Bearer {token}"})


def test_an_admin_cannot_send_a_payment_request_as_a_member(client):
    refused = _post(client, "/api/settlements/", iss=impersonation.ISSUER, act={"sub": "Gavin"})
    assert refused.status_code == 403
    assert "Sam zelf" in refused.json()["detail"]
    # One handed out before tokens said who was behind them.
    assert _post(client, "/api/settlements/", iss=impersonation.ISSUER).status_code == 403


def test_the_log_says_which_admin_changed_something(client):
    assert _post(client, "/api/rides/", iss=impersonation.ISSUER, act={"sub": "Gavin"}).json() == "Sam"
    assert client.logged == ["Impersonation: admin Gavin as Sam: POST /api/rides/"]


def test_the_member_themselves_is_not_touched(client):
    assert _post(client, "/api/settlements/", iss="https://x.supabase.co/auth/v1").status_code == 200
    assert client.logged == []
