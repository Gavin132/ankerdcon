"""Sign-ups of a trip that is over: your own stay yours, other people's are for an admin."""
import pytest

from test_admin_merge import env  # noqa: F401 (env is a fixture)


@pytest.fixture
def trip(env):  # noqa: F811
    fake, client, user = env
    fake.db["event_days"] = [
        {"id": "old", "event_id": "past", "date": "2020-01-01", "participants": ["Timo"]},
        {"id": "gone", "event_id": "live", "date": "2020-01-01", "participants": []},
        {"id": "next", "event_id": "live", "date": "2999-01-01", "participants": []},
    ]
    user["name"] = "Zoe"
    return fake, client, user


def test_a_member_cannot_change_who_was_there(trip):
    fake, client, _ = trip
    refused = client.post("/api/calendar/old/leave/bulk", json={"user_names": ["Timo"]})
    assert refused.status_code == 403, refused.text
    assert client.post("/api/calendar/old/rsvp", json={"user_name": "Timo"}).status_code == 403
    assert client.post("/api/calendar/old/leave", json={"user_name": "Timo"}).status_code == 403
    assert fake.db["event_days"][0]["participants"] == ["Timo"]


def test_but_can_change_their_own(trip):
    _, client, _ = trip
    assert client.post("/api/calendar/old/rsvp/bulk", json={"user_names": ["Zoe"]}).status_code == 204


def test_a_trip_with_a_day_to_come_is_not_over(trip):
    _, client, _ = trip
    assert client.post("/api/calendar/gone/rsvp/bulk", json={"user_names": ["Timo"]}).status_code == 204
