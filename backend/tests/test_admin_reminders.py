"""An admin's reminder: each person only their own points, only people of the event, and the answer says who it misses."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
from app.config import get_settings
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
        admin_reminders.discord_bot, "deliver_dm",
        lambda _token, discord_id, content: told.update({discord_id: content}) or told.get("answer", {}).get(discord_id, "sent"),
    )
    monkeypatch.setattr(admin_reminders.push_service, "send_push", lambda _s, names, *_a: told.get("push", {}).get(names[0], 0))
    settings = SimpleNamespace(discord_bot_token="t", app_url="https://x.nl")
    main.app.dependency_overrides[get_settings] = lambda: settings
    told["settings"] = settings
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
    assert answer.json() == {"sent": 2, "unreachable": [], "refused": [], "problem": None}
    assert "rit terug" in told["1"] and "ticket" not in told["1"] and "HMIA" in told["1"]
    assert "ticket" in told["2"] and "kamer" in told["2"]


def test_says_who_is_not_reached_and_leaves_strangers_alone(env):
    client, told = env
    answer = remind(client, "e1", ("Kim", ["payment"]), ("Noor", ["payment"]), ("Niemand", ["ticket"]))
    assert answer.json() == {"sent": 0, "unreachable": ["Kim", "Noor", "Niemand"], "refused": [], "problem": None}
    assert "4" not in told


def test_unknown_event_and_unknown_point_are_refused(env):
    client, told = env
    assert remind(client, "nope", ("Sam", ["ticket"])).status_code == 404
    assert remind(client, "e1", ("Sam", ["iets"])).status_code == 422
    assert set(told) == {"settings"}


def test_only_counts_what_discord_took(env):
    client, told = env
    told["answer"] = {"2": "closed"}
    answer = remind(client, "e1", ("Sam", ["ticket"]), ("Lou", ["ticket"])).json()
    assert (answer["sent"], answer["refused"], answer["problem"]) == (1, ["Lou"], None)


def test_says_when_it_is_the_bot_and_not_the_people(env):
    client, told = env
    told["answer"] = {"1": "token"}
    assert "DISCORD_BOT_TOKEN" in remind(client, "e1", ("Sam", ["ticket"])).json()["problem"]
    told["answer"] = {"1": "failed"}
    assert "opnieuw" in remind(client, "e1", ("Sam", ["ticket"])).json()["problem"]
    told["settings"].discord_bot_token = ""
    answer = remind(client, "e1", ("Sam", ["ticket"])).json()
    assert answer["sent"] == 0 and "bot" in answer["problem"]


def test_a_push_counts_for_who_has_discord_off(env):
    """Choosing push switches Discord off: the admin was told that nobody on push could be reached."""
    client, told = env
    told["push"] = {"Kim": 1, "Lou": 2}
    told["answer"] = {"2": "closed"}
    answer = remind(client, "e1", ("Sam", ["ticket"]), ("Kim", ["ticket"]), ("Lou", ["ticket"])).json()
    assert answer == {"sent": 3, "unreachable": [], "refused": [], "problem": None}


def test_a_push_still_arrives_without_a_bot(env):
    client, told = env
    told["push"] = {"Kim": 1}
    told["settings"].discord_bot_token = ""
    answer = remind(client, "e1", ("Sam", ["ticket"]), ("Kim", ["ticket"])).json()
    assert answer["sent"] == 1 and "bot" in answer["problem"] and answer["unreachable"] == []


def test_who_has_not_voted_can_be_reminded(env):
    client, told = env
    assert remind(client, "e1", ("Sam", ["vote"])).json()["sent"] == 1
    assert "ticket poll" in told["1"]
