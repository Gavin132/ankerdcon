"""Voting on a ticket poll with a Discord button (issue 74)."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

import main
from app.config import get_settings
from app.routers import discord_interactions
from app.services import discord_polls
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
    monkeypatch.setattr(discord_polls, "supabase", fake)
    edits = []
    fake.edits = edits

    class _Ok:
        def raise_for_status(self):
            pass

    monkeypatch.setattr(discord_polls.requests, "patch", lambda url, **kw: (edits.append((url, kw["json"])), _Ok())[1])
    settings = get_settings().model_copy(update={"discord_public_key": _PUBLIC, "discord_bot_token": "x"})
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
    return {"type": 3, "channel_id": "c", "message": {"id": "m"}, "member": {"user": {"id": user}}, "data": {"custom_id": f"tv:p1:{choice}"}}


def test_ping_and_bad_signature(post):
    _, send = post
    assert send({"type": 1}).json() == {"type": 1}
    assert send({"type": 1}, sign=False).status_code == 401


def test_a_member_votes(post):
    fake, send = post
    reply = send(_click()).json()
    assert reply["type"] == 4 and reply["data"]["flags"] == 64 and "Za" in reply["data"]["content"]
    assert fake.db["ticket_votes"][0]["voter"] == "Sam"
    url, message = fake.edits[0]
    assert url.endswith("/channels/c/messages/m")
    # Counts, never names.
    assert "HMIA" in message["content"] and "**1**" in message["content"] and "Sam" not in message["content"]


def test_a_stranger_cannot_vote(post):
    fake, send = post
    reply = send(_click(user="999")).json()
    assert reply["type"] == 4 and reply["data"]["flags"] == 64
    assert fake.db["ticket_votes"] == []


def test_a_bought_poll_loses_its_buttons():
    poll = {"id": "p1", "status": "bought", "buyer": "Kim", "chosen_option": "o1", "options": [{"id": "o1", "label": "Za"}]}
    message = discord_polls.poll_message(poll, "HMIA", [])
    assert message["components"] == [] and "Kim heeft **Za** gekocht." in message["content"]
