"""The reminder an hour before a ride leaves, run against canned rows."""
import asyncio
from datetime import datetime

import pytest

from app.services import reminder_scheduler as rs


class _Result:
    def __init__(self, data):
        self.data = data


class FakeDb:
    def __init__(self, rides, fail_update=False):
        self.rides, self.fail_update, self.updates = rides, fail_update, []
        self.profiles = [
            {"name": "Sam", "discord_username": "sam_d", "aliases": []},
            {"name": "Noor", "discord_username": None, "aliases": ["Nora"]},
        ]

    def table(self, name):
        return _Query(self, name)


class _Query:
    def __init__(self, db, name):
        self.db, self.name, self.payload = db, name, None

    def select(self, *_):
        return self

    def gte(self, *_):
        return self

    def eq(self, *_):
        return self

    def update(self, payload):
        self.payload = payload
        return self

    def execute(self):
        if self.payload is None:
            return _Result(self.db.rides if self.name == "rides" else self.db.profiles)
        if self.db.fail_update:
            raise RuntimeError("no such column")
        self.db.updates.append(self.payload)
        return _Result([])


@pytest.fixture
def sent(monkeypatch):
    sent = []
    monkeypatch.setattr(
        rs.notification_service,
        "broadcast_category_dm",
        lambda token, cat, msg, eligible_names=None, url="/": sent.append((eligible_names, msg, url)),
    )
    monkeypatch.setattr(rs, "get_settings", lambda: type("S", (), {"discord_bot_token": "t"})())
    monkeypatch.setattr(rs, "_local_now", lambda: datetime(2027, 1, 3, 8, 10))
    return sent


def _run(monkeypatch, fail_update=False, **ride):
    row = {
        "id": "r1", "driver": "sam_d", "passengers": ["Sam", "Nora"], "start_location": "Lelystad Centrum",
        "departure_time": "2027-01-03 09:00", "time_known": True, **ride,
    }
    db = FakeDb([row], fail_update)
    monkeypatch.setattr(rs, "supabase", db)
    asyncio.run(rs.check_and_send_ride_reminders())
    return db


def test_driver_and_passengers_are_told_once_under_their_current_name(monkeypatch, sent):
    db = _run(monkeypatch)
    assert [(names, url) for names, _, url in sent] == [({"Sam"}, "/rides/r1"), ({"Noor"}, "/rides/r1")]
    assert "Je vertrekt om 09:00 vanaf Lelystad Centrum" in sent[0][1]
    assert "Met: Noor" in sent[0][1]
    assert "Sam vertrekt om 09:00" in sent[1][1]
    assert len(db.updates) == 1 and db.updates[0]["reminded_at"]


@pytest.mark.parametrize("ride", [
    {"departure_time": "2027-01-03 09:30"},  # more than an hour away
    {"departure_time": "2027-01-03 08:00"},  # already left
    {"time_known": False},
    {"reminded_at": "2027-01-03T07:00:00+00:00"},
])
def test_nothing_is_sent_for_a_ride_that_is_not_due(monkeypatch, sent, ride):
    _run(monkeypatch, **ride)
    assert sent == []


def test_nothing_is_sent_when_the_ride_cannot_be_marked(monkeypatch, sent):
    """Before the migration the column is missing; sending anyway would repeat every five minutes."""
    _run(monkeypatch, fail_update=True)
    assert sent == []


def test_every_car_to_an_activity_is_told_about_its_own_driver(monkeypatch, sent):
    _run(monkeypatch, direction="Restaurant", driver="Ada", passengers=["Sam", "Noor", "Bo"], restaurant_drivers=[
        {"name": "sam_d", "seats": 4, "passengers": ["Sam", "Nora"]}, {"name": "Bo", "seats": 4, "passengers": ["Bo"]},
    ])
    assert [names for names, *_ in sent] == [{"Sam"}, {"Noor"}, {"Bo"}]
