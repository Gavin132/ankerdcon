"""Changing a cosplay: its wearer or an admin, and never who wears it."""
import pytest
from fastapi.testclient import TestClient

import app.dependencies as deps
import main
from app.dependencies import get_current_user
from app.routers import cosplays
from tests.test_settlements_flow import FakeSupabase

_BODY = {"character_name": "Zoro", "series": "One Piece", "notes": None, "inspo_images": [], "linked_event_ids": ["d1", "d2"]}


@pytest.fixture
def env(monkeypatch):
    fake = FakeSupabase()
    fake.db["profiles"] = [{"id": "s", "name": "Sam", "is_admin": False}, {"id": "k", "name": "Kim", "is_admin": False}]
    fake.db["cosplays"] = [{
        "id": "c1", "user_name": "Sam", "character_name": "Luffy", "series": None, "notes": "hoed kwijt",
        "inspo_images": [], "linked_event_ids": ["d1"], "created_at": "2027-01-01",
    }]
    monkeypatch.setattr(cosplays, "supabase", fake)
    monkeypatch.setattr(deps, "supabase", fake)
    user = {"name": "Sam"}
    main.app.dependency_overrides[get_current_user] = lambda: user["name"]
    yield fake, TestClient(main.app), user
    main.app.dependency_overrides.pop(get_current_user, None)


def test_the_wearer_changes_it_and_it_stays_theirs(env):
    fake, client, _ = env
    r = client.put("/api/cosplays/c1", json={**_BODY, "user_name": "Kim"})
    assert r.status_code == 200, r.text
    row = fake.db["cosplays"][0]
    assert (row["character_name"], row["notes"], row["linked_event_ids"], row["user_name"]) == ("Zoro", None, ["d1", "d2"], "Sam")


def test_somebody_else_cannot(env):
    fake, client, user = env
    user["name"] = "Kim"
    assert client.put("/api/cosplays/c1", json=_BODY).status_code == 403
    assert fake.db["cosplays"][0]["character_name"] == "Luffy"


def test_it_needs_a_day_and_has_to_exist(env):
    _, client, _ = env
    assert client.put("/api/cosplays/c1", json={**_BODY, "linked_event_ids": []}).status_code == 422
    assert client.put("/api/cosplays/nope", json=_BODY).status_code == 404
