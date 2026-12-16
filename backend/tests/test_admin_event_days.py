"""Moving or deleting an event day: reminders are re-armed, and a day that rides, activities or
bills hang on cannot be deleted from under them."""
from test_admin_merge import env  # noqa: F401 (env is a fixture)


def _event_and_day(fake):
    fake.db["events"] = [{"id": "ev1", "event_name": "Con", "reminders_sent": ["7d", "1d"]}]
    fake.db["event_days"] = [{"id": "d1", "event_id": "ev1", "date": "2026-09-25", "has_con": True}]


def test_moving_a_day_makes_the_countdown_notices_due_again(env):  # noqa: F811
    fake, client, _ = env
    _event_and_day(fake)
    assert client.put("/api/admin/event-days/d1", json={"date": "2026-10-02"}).status_code == 204
    assert fake.db["events"][0]["reminders_sent"] == []


def test_a_day_with_rides_cannot_be_deleted(env):  # noqa: F811
    fake, client, _ = env
    _event_and_day(fake)
    fake.db["rides"] = [{"id": "r1", "linked_event_id": "d1"}, {"id": "r2", "linked_event_id": "d1"}]
    fake.db["expenses"] = [{"id": "x1", "linked_event_id": "d1"}]
    refused = client.delete("/api/admin/event-days/d1")
    assert refused.status_code == 409
    assert "2 ritten" in refused.json()["detail"] and "1 uitgaven" in refused.json()["detail"]
    assert fake.db["event_days"]


def test_an_empty_day_can_be_deleted(env):  # noqa: F811
    fake, client, _ = env
    _event_and_day(fake)
    assert client.delete("/api/admin/event-days/d1").status_code == 204
    assert not fake.db["event_days"]


def test_an_admin_cannot_delete_or_deactivate_themselves(env):  # noqa: F811
    fake, client, _ = env
    assert client.delete("/api/admin/users/admin").status_code == 400
    assert any(p["id"] == "admin" for p in fake.db["profiles"])
    refused = client.post("/api/admin/users/bulk-delete", json={"user_ids": ["admin"]})
    assert refused.status_code == 503
    assert any(p["id"] == "admin" for p in fake.db["profiles"])


def test_a_group_rename_and_delete_carry_the_events_along(env):  # noqa: F811
    fake, client, _ = env
    fake.db["event_groups"] = [{"id": "g1", "name": "HDCC"}]
    fake.db["events"] = [{"id": "e1", "event_group_id": "HDCC"}, {"id": "e2", "event_group_id": "Other"}]
    assert client.put("/api/admin/event-groups/g1", json={"name": "HMIA"}).status_code == 204
    assert [e["event_group_id"] for e in fake.db["events"]] == ["HMIA", "Other"]
    assert client.delete("/api/admin/event-groups/g1").status_code == 204
    assert [e["event_group_id"] for e in fake.db["events"]] == [None, "Other"]
