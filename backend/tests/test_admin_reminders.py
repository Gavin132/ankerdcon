"""An admin's reminder: each person only their own points, only people of the event, and the answer says who it misses."""
import pytest
from fastapi.testclient import TestClient

import main
from app.dependencies import get_admin_user, get_current_user
from app.routers import admin_reminders
from tests.test_settlements_flow import FakeSupabase


@pytest.fixture
def env(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "events": [{"id": "e1", "event_name": "HMIA"}],
        "event_days": [{"id": "d1", "event_id": "e1", "participants": ["Sam", "Loutje", "Kim"]}],
        "profiles": [
            {"id": "s", "name": "Sam", "aliases": [], "discord_id": "1"},
            {"id": "l", "name": "Lou", "aliases": ["Loutje"], "discord_id": "2"},
            {"id": "k", "name": "Kim", "aliases": [], "discord_id": None},
            {"id": "n", "name": "Noor", "aliases": [], "discord_id": "4"},
        ],
    }
    monkeypatch.setattr(admin_reminders, "supabase", fake)
    told = {}
    monkeypatch.setattr(
        admin_reminders.notification_service, "send_personal_dm",
        lambda _token, profile_id, content, title: told.update({profile_id: content}),
    )
    main.app.dependency_overrides[get_current_user] = lambda: "Ada"
    main.app.dependency_overrides[get_admin_user] = lambda: "Ada"
    yield TestClient(main.app), told
    main.app.dependency_overrides.clear()


def remind(client, trip, *people):
    return client.post(f"/api/admin/trips/{trip}/remind", json={"people": [{"name": n, "items": i} for n, i in people]})


@pytest.mark.parametrize("trip", ["e1", "d1"])
def test_everyone_gets_only_their_own_points(env, trip):
    client, told = env
    answer = remind(client, trip, ("Sam", ["ride_back"]), ("Lou", ["ticket", "room"]))
    assert answer.json() == {"sent": 2, "unreachable": []}
    assert "rit terug" in told["s"] and "ticket" not in told["s"] and "HMIA" in told["s"]
    assert "ticket" in told["l"] and "kamer" in told["l"]


def test_says_who_is_not_reached_and_leaves_strangers_alone(env):
    client, told = env
    answer = remind(client, "e1", ("Kim", ["payment"]), ("Noor", ["payment"]), ("Niemand", ["ticket"]))
    assert answer.json() == {"sent": 0, "unreachable": ["Kim", "Noor", "Niemand"]}
    assert "n" not in told


def test_unknown_event_and_unknown_point_are_refused(env):
    client, told = env
    assert remind(client, "nope", ("Sam", ["ticket"])).status_code == 404
    assert remind(client, "e1", ("Sam", ["iets"])).status_code == 422
    assert told == {}
