"""Somebody whose ride or activity is changed or taken away by another person hears it, also when an admin does it."""
import pytest
from fastapi.testclient import TestClient

import main
from app import dependencies
from app.core import atomic
from app.dependencies import get_admin_user, get_current_user
from app.routers import admin as admin_router
from app.routers import meals as meals_router
from app.services import change_messages
from tests.test_settlements_flow import FakeSupabase

RIDE = {
    "id": "r1", "direction": "Inbound", "driver": "Sam", "passengers": ["Sam", "Lou", "Ada"], "restaurant_drivers": [],
    "departure_time": "2099-01-16T09:00", "start_location": "Utrecht", "time_known": True, "total_seats": 5,
}
MEAL = {"id": "m1", "meal_name": "Lunch", "time": "2099-01-16 13:00", "location": "Hal 5", "created_by": "Sam", "participants": ["Lou", "Sam"]}


@pytest.fixture
def env(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "profiles": [{"id": n.lower(), "name": n, "aliases": [], "is_admin": n == "Ada"} for n in ("Ada", "Sam", "Lou")],
        "rides": [dict(RIDE)],
        "meals": [dict(MEAL)],
    }
    for module in (admin_router, meals_router, atomic, dependencies, change_messages):
        monkeypatch.setattr(module, "supabase", fake)
    told = []
    monkeypatch.setattr(
        change_messages.notification_service, "send_personal_dm",
        lambda _token, profile_id, content, title: told.append((profile_id, title, content)),
    )
    main.app.dependency_overrides[get_current_user] = lambda: "Ada"
    main.app.dependency_overrides[get_admin_user] = lambda: "Ada"
    yield fake, TestClient(main.app), told
    main.app.dependency_overrides.clear()


def who(told):
    return [(person, title) for person, title, _ in told]


def test_an_admin_changing_a_ride_tells_the_driver_and_passengers_but_not_themselves(env):
    _, client, told = env
    assert client.put("/api/admin/rides/r1", json={"departure_time": "2099-01-16T10:30"}).status_code == 204
    assert who(told) == [("sam", "Rit aangepast"), ("lou", "Rit aangepast")]
    assert "16-01-2099 om 10:30" in told[0][2]


def test_a_change_that_moves_nothing_is_not_news(env):
    _, client, told = env
    assert client.put("/api/admin/rides/r1", json={"total_seats": 4, "departure_time": "2099-01-16 09:00"}).status_code == 204
    assert told == []


@pytest.mark.parametrize("call", [
    lambda c: c.delete("/api/admin/rides/r1"),
    lambda c: c.post("/api/admin/rides/bulk-delete", json={"ride_ids": ["r1"]}),
])
def test_an_admin_deleting_a_ride_tells_everyone_in_it(env, call):
    fake, client, told = env
    assert call(client).status_code == 204
    assert fake.db["rides"] == []
    assert who(told) == [("sam", "Rit verwijderd"), ("lou", "Rit verwijderd")]


def test_clearing_away_an_old_ride_tells_nobody(env):
    fake, client, told = env
    fake.db["rides"][0]["departure_time"] = "2020-01-16T09:00"
    assert client.delete("/api/admin/rides/r1").status_code == 204
    assert told == []


def test_a_passenger_an_admin_takes_out_hears_it(env):
    _, client, told = env
    assert client.delete("/api/admin/rides/r1/passengers/Lou").status_code == 204
    assert who(told) == [("lou", "Je zit niet meer in de rit"), ("sam", "Er rijdt iemand niet meer mee")]


def test_moving_or_cancelling_an_activity_tells_who_signed_up(env):
    _, client, told = env
    assert client.put("/api/meals/m1", json={"extra_notes": "Neem een jas mee"}).status_code == 204
    assert told == []
    assert client.put("/api/meals/m1", json={"time": "2099-01-16 14:00"}).status_code == 204
    assert client.delete("/api/meals/m1").status_code == 204
    assert who(told) == [
        ("sam", "Activiteit aangepast"), ("lou", "Activiteit aangepast"),
        ("sam", "Activiteit gaat niet door"), ("lou", "Activiteit gaat niet door"),
    ]


def test_somebody_on_the_list_under_an_old_name_hears_it_too(env):
    fake, client, told = env
    fake.db["profiles"][2]["aliases"] = ["Loutje"]
    fake.db["meals"][0]["participants"] = ["Loutje"]
    assert client.delete("/api/meals/m1").status_code == 204
    assert who(told) == [("lou", "Activiteit gaat niet door")]


def test_an_admin_cancelling_an_activity_does_too(env):
    _, client, told = env
    assert client.put("/api/admin/meals/m1", json={"location": ""}).status_code == 204
    assert client.post("/api/admin/meals/bulk-delete", json={"meal_ids": ["m1"]}).status_code == 204
    assert [title for _, title in who(told)] == ["Activiteit aangepast"] * 2 + ["Activiteit gaat niet door"] * 2
