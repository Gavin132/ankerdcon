import json

import pytest
from pydantic import ValidationError

from app.models.rides import CreateRideRequest

_CAR = {"direction": "Inbound", "vehicle_type": "Car", "driver": "Sam", "departure_time": "2026-12-30T23:59", "total_seats": 5}


def test_a_car_without_a_time_may_leave_the_start_open():
    assert CreateRideRequest(**_CAR, time_known=False, start_location="").start_location == ""


def test_a_ride_with_a_time_needs_a_start():
    with pytest.raises(ValidationError):
        CreateRideRequest(**_CAR, start_location=" ")


# ── An admin planning cars for people who are not on the app ─────────────────────────────────────

def test_an_admin_registers_a_car_for_a_placeholder_and_puts_people_in_it(monkeypatch):
    from fastapi.testclient import TestClient

    import main
    from app.core import atomic
    from app.dependencies import get_current_user
    from app import dependencies
    from app.routers import rides as rides_router
    from app.services import change_messages
    from tests.test_settlements_flow import FakeSupabase

    fake = FakeSupabase()
    fake.db = {
        "profiles": [
            {"id": "a", "name": "Admin", "aliases": [], "is_admin": True},
            {"id": "p", "name": "Placeholder", "aliases": [], "is_admin": False},
            {"id": "q", "name": "Kim", "aliases": [], "is_admin": False},
            {"id": "r", "name": "Lou", "aliases": [], "is_admin": False},
        ],
        "rides": [],
    }
    # `passengers` is a text[] column: the compare-and-swap sends it as {a,b}, which the stand-in must read too.
    def filter_array(self, col, op, val):
        wanted = [v.strip('"') for v in val.strip("{}").split(",") if v] if val.startswith("{") else json.loads(val)
        return self._add(lambda r: r.get(col) == wanted)

    monkeypatch.setattr(type(fake.table("x")), "filter", filter_array)
    for module in (rides_router, atomic, dependencies, change_messages):
        monkeypatch.setattr(module, "supabase", fake)
    main.app.dependency_overrides[get_current_user] = lambda: "Admin"
    try:
        client = TestClient(main.app)
        body = {**_CAR, "driver": "Placeholder", "time_known": False, "start_location": "", "total_seats": 3}
        ride = client.post("/api/rides/", json=body).json()
        assert ride["driver"] == "Placeholder" and ride["passengers"] == ["Placeholder"] and ride["time_known"] is False

        assert client.post(f"/api/rides/{ride['id']}/claim", json={"user_name": "Kim"}).status_code == 200
        assert client.post(f"/api/rides/{ride['id']}/claim", json={"user_name": "Lou"}).json()["is_full"] is True
        # The car is full now: a fourth is refused.
        fake.db["profiles"].append({"id": "s", "name": "Max", "aliases": [], "is_admin": False})
        assert client.post(f"/api/rides/{ride['id']}/claim", json={"user_name": "Max"}).status_code == 400

        left = client.post(f"/api/rides/{ride['id']}/leave", json={"user_name": "Kim"}).json()
        assert left["passengers"] == ["Placeholder", "Lou"]

        # Passengers hear about a new time and about the car going away; the one who changes it does not.
        told = []
        monkeypatch.setattr(
            rides_router.notification_service, "send_personal_dm",
            lambda _token, profile_id, content, title: told.append((profile_id, title)),
        )
        later = {"departure_time": "2099-12-30T10:30", "start_location": "Lelystad"}
        assert client.patch(f"/api/rides/{ride['id']}", json=later).status_code == 200
        assert client.patch(f"/api/rides/{ride['id']}", json=later).status_code == 200  # same again: no second message
        assert client.delete(f"/api/rides/{ride['id']}").status_code == 204
        # Placeholder drives, and did not make the change either.
        assert told == [("p", "Rit aangepast"), ("r", "Rit aangepast"), ("p", "Rit verwijderd"), ("r", "Rit verwijderd")]
    finally:
        main.app.dependency_overrides.clear()
