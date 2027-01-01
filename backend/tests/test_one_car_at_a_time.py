"""Nobody can be in two cars going the same way on the same day, and a driver can change the seats of their car."""
import json

import pytest
from fastapi.testclient import TestClient

import main
from app import dependencies
from app.core import atomic
from app.dependencies import get_current_user
from app.routers import rides as rides_router
from tests.test_settlements_flow import FakeSupabase


def _car(ride_id, driver, passengers, **extra):
    return {
        "id": ride_id, "direction": "Inbound", "vehicle_type": "Car", "driver": driver, "passengers": passengers,
        "departure_time": "2099-07-10T09:00", "start_location": "Lelystad", "total_seats": 4, "linked_event_id": "d1", **extra,
    }


@pytest.fixture
def app(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "profiles": [
            {"id": n, "name": n, "aliases": ["oude kim"] if n == "Kim" else [], "is_admin": False} for n in ("Sam", "Bram", "Kim")
        ],
        "rides": [_car("sam", "Sam", ["Sam", "oude kim"]), _car("bram", "Bram", ["Bram"])],
    }

    def filter_array(self, col, op, val):
        wanted = [v.strip('"') for v in val.strip("{}").split(",") if v] if val.startswith("{") else json.loads(val)
        return self._add(lambda r: r.get(col) == wanted)

    monkeypatch.setattr(type(fake.table("x")), "filter", filter_array)
    for module in (rides_router, atomic, dependencies):
        monkeypatch.setattr(module, "supabase", fake)
    fake.me = "Kim"
    main.app.dependency_overrides[get_current_user] = lambda: fake.me
    fake.client = TestClient(main.app)
    fake.ride = lambda ride_id: next(r for r in fake.db["rides"] if r["id"] == ride_id)
    yield fake
    main.app.dependency_overrides.clear()


def _claim(app, ride_id, name, **extra):
    return app.client.post(f"/api/rides/{ride_id}/claim", json={"user_name": name, **extra})


def test_a_second_car_is_refused_also_under_a_former_name(app):
    res = _claim(app, "bram", "Kim")
    assert res.status_code == 409
    assert res.json()["detail"] == "Je zit al in de auto van Sam. Stap daar eerst uit."
    assert app.ride("bram")["passengers"] == ["Bram"]


def test_switching_takes_the_new_seat_and_gives_up_the_old_one(app):
    assert _claim(app, "bram", "Kim", switch=True).status_code == 200
    assert app.ride("bram")["passengers"] == ["Bram", "Kim"]
    assert app.ride("sam")["passengers"] == ["Sam"]


def test_a_full_car_does_not_cost_you_the_seat_you_had(app):
    app.ride("bram")["total_seats"] = 1
    assert _claim(app, "bram", "Kim", switch=True).status_code == 400
    assert app.ride("sam")["passengers"] == ["Sam", "oude kim"]


def test_a_driver_cannot_ride_along_even_by_switching(app):
    app.me = "Sam"
    res = _claim(app, "bram", "Sam", switch=True)
    assert res.status_code == 409 and "rijdt zelf al" in res.json()["detail"]


@pytest.mark.parametrize("other", [{"direction": "Outbound"}, {"linked_event_id": "d2"}, {"vehicle_type": "Public Transport"}])
def test_another_day_direction_or_the_train_is_no_clash(app, other):
    app.ride("bram").update(other)
    assert _claim(app, "bram", "Kim").status_code == 200


def test_the_driver_changes_the_seats_but_not_below_who_is_in(app):
    app.me = "Sam"
    trip = {"departure_time": "2099-07-10T09:00", "start_location": "Lelystad"}
    assert app.client.patch("/api/rides/sam", json={**trip, "total_seats": 1}).status_code == 400
    assert app.client.patch("/api/rides/sam", json={**trip, "total_seats": 6}).json()["total_seats"] == 6
    # An older app that does not send seats leaves them alone.
    assert app.client.patch("/api/rides/sam", json=trip).json()["total_seats"] == 6


def _offer(app, **extra):
    body = {
        "direction": "Inbound", "vehicle_type": "Car", "driver": app.me, "departure_time": "2099-07-10T10:00",
        "start_location": "Almere", "total_seats": 4, "linked_event_id": "d1", "time_known": True, **extra,
    }
    return app.client.post("/api/rides/", json=body)


def test_offering_your_own_car_gives_up_the_seat_you_had(app):
    assert _offer(app).status_code == 200
    assert app.ride("sam")["passengers"] == ["Sam"]


def test_a_ride_the_other_way_leaves_your_seat_alone(app):
    assert _offer(app, direction="Outbound").status_code == 200
    assert app.ride("sam")["passengers"] == ["Sam", "oude kim"]


def test_answers_are_saved_per_trip_and_direction_and_taken_back(app):
    app.db["events"] = [{"id": "E"}]
    app.db["event_days"] = [{"id": "d1", "event_id": "E"}]

    def put(**body):
        return app.client.put("/api/rides/answers/d1", json=body)

    assert put(direction="Inbound", answer="lift").status_code == 204
    assert put(direction="Inbound", answer="self").status_code == 204
    assert put(direction="Outbound", answer="lift").status_code == 204
    got = app.client.get("/api/rides/answers/E").json()
    assert {(a["user_name"], a["direction"], a["answer"]) for a in got} == {("Kim", "Inbound", "self"), ("Kim", "Outbound", "lift")}
    assert put(direction="Inbound", answer=None).status_code == 204
    assert len(app.client.get("/api/rides/answers/E").json()) == 1
