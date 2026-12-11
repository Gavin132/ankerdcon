"""The admins' planning pins: where each car stands on the map."""
import pytest
from fastapi.testclient import TestClient

import main
from app.dependencies import get_admin_user
from app.routers import admin
from tests.test_settlements_flow import FakeSupabase


@pytest.fixture
def env(monkeypatch):
    fake = FakeSupabase()
    fake.db = {"rides": [{"id": "r1"}], "ride_plan_pins": []}
    # The stand-in has no upsert: one pin per ride, so replace by hand.
    def upsert(self, row, on_conflict):
        self.db["ride_plan_pins"] = [r for r in self.db["ride_plan_pins"] if r["ride_id"] != row["ride_id"]]
        return self.insert(row)
    monkeypatch.setattr(type(fake.table("x")), "upsert", upsert, raising=False)
    monkeypatch.setattr(admin, "supabase", fake)
    main.app.dependency_overrides[get_admin_user] = lambda: "Admin"
    yield fake, TestClient(main.app)
    main.app.dependency_overrides.pop(get_admin_user, None)


def test_a_pin_is_set_moved_listed_and_removed(env):
    fake, client = env
    assert client.put("/api/admin/planning/pins/r1", json={"lat": 52.1, "lng": 5.2}).status_code == 200
    client.put("/api/admin/planning/pins/r1", json={"lat": 52.3, "lng": 5.4})
    assert client.get("/api/admin/planning/pins").json() == [{"ride_id": "r1", "lat": 52.3, "lng": 5.4}]
    assert client.delete("/api/admin/planning/pins/r1").status_code == 204
    assert client.get("/api/admin/planning/pins").json() == []


def test_a_pin_needs_a_real_ride_and_a_real_place(env):
    _, client = env
    assert client.put("/api/admin/planning/pins/nope", json={"lat": 52, "lng": 5}).status_code == 404
    assert client.put("/api/admin/planning/pins/r1", json={"lat": 152, "lng": 5}).status_code == 422
