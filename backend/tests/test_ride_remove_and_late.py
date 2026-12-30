"""A driver who drops out: their passengers go to other cars in the same step. And telling your car you are later."""
import json
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

import main
from app import dependencies
from app.core import atomic
from app.core.throttle import forget_budgets
from app.dependencies import get_current_user
from app.routers import rides as rides_router
from app.services import change_messages
from tests.test_settlements_flow import FakeSupabase


def _car(ride_id, driver, passengers, **extra):
    return {
        "id": ride_id, "direction": "Inbound", "vehicle_type": "Car", "driver": driver, "passengers": [driver, *passengers],
        "departure_time": "2099-07-10T09:00", "start_location": "Lelystad", "total_seats": 3, "linked_event_id": "d1", **extra,
    }


@pytest.fixture
def app(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "profiles": [{"id": n.lower(), "name": n, "aliases": [], "is_admin": n == "Ada"} for n in ("Sam", "Bram", "Noor", "Kim", "Lou", "Ada")],
        "rides": [_car("sam", "Sam", ["Kim", "Lou"]), _car("bram", "Bram", []), _car("noor", "Noor", ["Ada", "Daan"])],
    }

    def filter_array(self, col, op, val):
        wanted = [v.strip('"') for v in val.strip("{}").split(",") if v] if val.startswith("{") else json.loads(val)
        return self._add(lambda r: r.get(col) == wanted)

    rides_router._late.clear()
    monkeypatch.setattr(type(fake.table("x")), "filter", filter_array)
    for module in (rides_router, atomic, dependencies, change_messages):
        monkeypatch.setattr(module, "supabase", fake)
    fake.told = []
    monkeypatch.setattr(
        change_messages.notification_service, "send_personal_dm",
        lambda _t, pid, content, title: fake.told.append((pid, title, content)),
    )
    forget_budgets()
    fake.me = "Sam"
    main.app.dependency_overrides[get_current_user] = lambda: fake.me
    fake.client = TestClient(main.app)
    fake.ride = lambda ride_id: next((r for r in fake.db["rides"] if r["id"] == ride_id), None)
    yield fake
    main.app.dependency_overrides.clear()


def _remove(app, *moves):
    return app.client.post("/api/rides/sam/remove", json={"moves": [{"name": n, "ride_id": r} for n, r in moves]})


def _who(app):
    return {(pid, title) for pid, title, _ in app.told}


def test_passengers_move_and_everybody_hears_their_own_news(app):
    assert _remove(app, ("Kim", "bram")).status_code == 204
    assert app.ride("sam") is None
    assert app.ride("bram")["passengers"] == ["Bram", "Kim"]
    assert _who(app) == {("kim", "Je hebt een andere auto"), ("bram", "Er rijdt iemand met je mee"), ("lou", "Rit verwijderd")}


def test_a_full_car_moves_nobody_and_keeps_the_ride(app):
    res = _remove(app, ("Kim", "bram"), ("Lou", "noor"))
    assert res.status_code == 409
    assert "Noor" in res.json()["detail"]
    assert app.ride("bram")["passengers"] == ["Bram"]
    assert app.ride("sam")["passengers"] == ["Sam", "Kim", "Lou"]
    assert app.told == []


@pytest.mark.parametrize("change", [{"direction": "Outbound"}, {"linked_event_id": "d2"}, {"vehicle_type": "PublicTransport"}])
def test_only_cars_the_same_way_that_day(app, change):
    app.ride("bram").update(change)
    assert _remove(app, ("Kim", "bram")).status_code == 409
    assert app.ride("sam") is not None


def test_only_who_is_in_the_car_can_be_moved(app):
    assert _remove(app, ("Daan", "bram")).status_code == 409


def test_another_member_cannot_remove_the_car_but_an_admin_can(app):
    app.me = "Kim"
    assert _remove(app).status_code == 403
    app.me = "Ada"
    assert _remove(app).status_code == 204


def _late(app, ride_id="sam", minutes=10):
    return app.client.post(f"/api/rides/{ride_id}/late", json={"minutes": minutes})


def _today():
    return datetime.now(ZoneInfo("Europe/Amsterdam")).date().isoformat()


def test_later_tells_the_others_in_the_car_only(app):
    app.ride("sam")["departure_time"] = f"{_today()}T09:00"
    app.me = "Kim"
    assert _late(app).status_code == 204
    assert _who(app) == {("sam", "Kim is later"), ("lou", "Kim is later")}
    assert "10 minuten" in app.told[0][2]


def test_later_to_an_activity_tells_only_your_own_car(app):
    app.ride("sam").update(direction="Restaurant", departure_time=f"{_today()}T18:00", restaurant_drivers=[
        {"name": "Sam", "seats": 4, "passengers": ["Kim"]}, {"name": "Bram", "seats": 4, "passengers": ["Lou"]},
    ])
    app.me = "Kim"
    assert _late(app).status_code == 204
    assert _who(app) == {("sam", "Kim is later")}


def test_later_is_for_who_is_in_the_car_on_the_day(app):
    assert _late(app).status_code == 400
    app.me = "Bram"
    assert _late(app).status_code == 403
