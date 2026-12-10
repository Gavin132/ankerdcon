"""Voting on a ticket poll with a Discord button (issue 74)."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

import main
from app.config import get_settings
from app.routers import discord_interactions
from tests.test_settlements_flow import FakeSupabase

_KEY = Ed25519PrivateKey.generate()
_PUBLIC = _KEY.public_key().public_bytes_raw().hex()


@pytest.fixture
def post(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "profiles": [{"name": "Sam", "discord_id": "1", "is_active": True, "is_viewer": False}],
        "events": [{"id": "e1", "event_name": "HMIA"}],
        "ticket_polls": [{"id": "p1", "event_id": "e1", "status": "open", "options": [{"id": "o1", "label": "Za", "price": 40}]}],
        "ticket_votes": [],
    }

    # The stand-in has no upsert; one vote per test, so an insert is the same.
    monkeypatch.setattr(type(fake.table("x")), "upsert", lambda self, payload, on_conflict: self.insert(payload), raising=False)
    monkeypatch.setattr(discord_interactions, "supabase", fake)
    settings = get_settings().model_copy(update={"discord_public_key": _PUBLIC})
    main.app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(main.app)

    def send(payload, sign=True):
        body = json.dumps(payload).encode()
        signature = _KEY.sign(b"123" + body).hex() if sign else "00" * 64
        return client.post("/api/discord/interactions", content=body,
                           headers={"X-Signature-Ed25519": signature, "X-Signature-Timestamp": "123"})

    yield fake, send
    main.app.dependency_overrides.pop(get_settings, None)


def _click(user="1", choice="o1"):
    return {"type": 3, "member": {"user": {"id": user}}, "data": {"custom_id": f"tv:p1:{choice}"}}


def test_ping_and_bad_signature(post):
    _, send = post
    assert send({"type": 1}).json() == {"type": 1}
    assert send({"type": 1}, sign=False).status_code == 401


def test_a_member_votes(post):
    fake, send = post
    reply = send(_click()).json()
    assert reply["type"] == 7 and "Sam" in reply["data"]["content"] and "HMIA" in reply["data"]["content"]
    assert fake.db["ticket_votes"][0]["voter"] == "Sam"


def test_a_stranger_cannot_vote(post):
    fake, send = post
    reply = send(_click(user="999")).json()
    assert reply["type"] == 4 and reply["data"]["flags"] == 64
    assert fake.db["ticket_votes"] == []
