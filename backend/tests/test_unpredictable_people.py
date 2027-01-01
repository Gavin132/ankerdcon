"""What the scenario review of January 2027 found: an event that is deleted, people who rename, cancel, leave or sleep late."""
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from fastapi import BackgroundTasks

from app import dependencies
from app.services import change_messages, notification_service as svc
from tests.test_notification_service import FakeSupabase, _profile, dmed, pushed  # noqa: F401
from tests.test_same_moment import P, car, e  # noqa: F401

TZ = ZoneInfo("Europe/Amsterdam")


def told(x):
    return sorted((who, title) for who, title, _ in x.told)


def dinner(**k):
    return {"id": "eat", "direction": "Restaurant", "vehicle_type": "Car", "driver": "Ada", "passengers": ["Sam", "Kim", "Lou"], "total_seats": 99,
            "departure_time": "2099-07-10T18:00", "linked_meal_id": "m1", "restaurant_drivers": [
                {"name": "Sam", "seats": 5, "passengers": ["Sam", "Kim"]}, {"name": "Lou", "seats": 5, "passengers": ["Lou"]}], **k}


# ── An event that is deleted ──
def test_an_event_with_things_on_it_is_not_deleted(e):  # noqa: F811
    e.me = "Ada"
    e.db["rides"] = [car("r", "Sam", [])]
    r = e.c.delete("/api/admin/events/ev")
    assert r.status_code == 409 and "Con heeft nog 1 rit" in r.json()["detail"]
    assert e.db["events"]


def test_who_signed_up_hears_that_an_event_is_off(e):  # noqa: F811
    e.me = "Ada"
    e.db["event_days"][0]["participants"] = ["Sam", "Kim", "Ada"]
    assert e.c.delete("/api/admin/events/ev").status_code == 204
    assert told(e) == [("kim", "Evenement gaat niet door"), ("sam", "Evenement gaat niet door")]


def test_deleting_several_events_still_tells_people_when_one_is_refused(e):  # noqa: F811
    e.me = "Ada"
    e.db["events"].append({"id": "ev2", "event_name": "Feest"})
    e.db["event_days"].append({"id": "d2", "event_id": "ev2", "date": "2099-08-10", "participants": ["Kim"]})
    e.db["rides"] = [car("r", "Sam", [])]
    r = e.c.post("/api/admin/events/bulk-delete", json={"event_ids": ["ev", "ev2"]})
    assert r.status_code == 409 and [x["id"] for x in e.db["events"]] == ["ev"]
    assert told(e) == [("kim", "Evenement gaat niet door")]


def test_an_event_that_is_over_goes_quietly(e):  # noqa: F811
    change_messages.event_deleted("Con", ["Sam"], "2020-01-01", "Ada")
    assert e.told == []


# ── Cars to an activity ──
def test_a_driver_to_an_activity_who_cancels_leaves_nobody_waiting(e):  # noqa: F811
    e.db["rides"] = [dinner()]
    assert e.c.post("/api/rides/eat/restaurant-driver/leave", json={"user_name": "Sam"}).status_code == 204
    assert told(e) == [("kim", "Rit gaat niet door")]


def test_who_changes_cars_is_missed_by_the_old_driver_only(e):  # noqa: F811
    e.db["rides"] = [dinner()]
    before = e.db["rides"][0]["restaurant_drivers"]
    after = [{"name": "Sam", "passengers": ["Sam"]}, {"name": "Lou", "passengers": ["Lou", "Kim"]}]
    change_messages.activity_cars_changed(e.db["rides"][0], before, after, "Kim")
    assert told(e) == [("sam", "Er rijdt iemand niet meer mee")]


def test_an_activity_that_moves_takes_its_cars_along(e):  # noqa: F811
    from app.routers import meals

    e.mp.setattr(meals, "supabase", e.fake)
    e.me = "Ada"
    e.db["meals"] = [{"id": "m1", "meal_name": "Diner", "time": "2099-07-10T18:30", "participants": [], "created_by": "Ada"}]
    e.db["rides"] = [dinner(reminded_at="2099-07-10T17:05:00")]
    assert e.c.put("/api/meals/m1", json={"time": "2099-07-10T20:00"}).status_code == 204
    assert (e.ride("eat")["departure_time"], e.ride("eat")["reminded_at"]) == ("2099-07-10T19:30", None)


# ── Somebody who is switched off ──
def test_switching_a_driver_off_tells_the_car_and_keeps_the_past(e):  # noqa: F811
    e.me = "Ada"
    e.db["profiles"][0]["discord_username"] = "sam_d"
    e.db["event_days"].append({"id": "old", "event_id": "ev0", "date": "01-06-2020", "participants": ["Sam"]})
    e.db["event_days"][0]["participants"] = ["sam_d", "Kim"]
    e.db["rides"] = [car("r", "Sam", ["Kim"]), car("old", "Sam", ["Kim"], departure_time="2020-06-01T09:00"), car("with", "Lou", ["Sam"])]
    e.db["hotel_rooms"] = []
    assert e.c.put("/api/admin/users/sam", json={"is_active": False}).status_code == 204
    assert [r["id"] for r in e.db["rides"]] == ["old", "with"]
    assert (e.ride("old")["passengers"], e.ride("with")["passengers"]) == (["Sam", "Kim"], ["Lou"])
    assert [d["participants"] for d in e.db["event_days"]] == [["Kim"], ["Sam"]]
    assert ("kim", "Rit verwijderd") in told(e) and ("lou", "Er rijdt iemand niet meer mee") in told(e)
    assert all(who != "sam" for who, _ in told(e))


# ── Names ──
def test_a_newcomer_does_not_get_the_name_a_deleted_member_left_on_a_bill(e):  # noqa: F811
    e.db["expense_shares"] = [{"id": "s", "participant": "Robin"}]
    assert dependencies._unique_profile_name("Robin") == "Robin2"
    assert dependencies._unique_profile_name("Robin", by_admin=True) == "Robin"


def test_somebody_signed_up_under_an_old_name_still_hears_about_their_event(monkeypatch, dmed, pushed):  # noqa: F811
    monkeypatch.setattr(svc, "supabase", FakeSupabase([_profile(aliases=["Sammie"], discord_username="sam_d")]))
    svc.broadcast_category_dm("tok", "ride_created", "x", trip_names={"Sammie"})
    svc.broadcast_category_dm("tok", "ride_created", "x", eligible_names={"sam_d"})
    svc.broadcast_category_dm("tok", "ride_created", "x", eligible_names={"Kim"})
    assert dmed == ["d1", "d1"]


# ── Quiet hours ──
@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2027, 1, 3, 8, 0, tzinfo=TZ)]
    monkeypatch.setattr(svc, "_local_now", lambda: now[0])
    monkeypatch.setattr(svc, "_local_hour", lambda: now[0].hour)
    monkeypatch.setattr(svc, "get_settings", lambda: type("S", (), {"discord_bot_token": "tok"})())
    svc._waiting.clear()
    yield now
    svc._waiting.clear()


def test_a_reminder_in_quiet_hours_comes_once_they_are_over(monkeypatch, dmed, pushed, clock):  # noqa: F811
    row = _profile(notification_categories=["event_reminder_1d", "ride_created"], quiet_hours_start=23, quiet_hours_end=10)
    monkeypatch.setattr(svc, "supabase", FakeSupabase([row]))
    svc.broadcast_category_dm("tok", "event_reminder_1d", "morgen")
    svc.broadcast_category_dm("tok", "ride_created", "nieuwe rit")  # news, in the app too: not kept
    svc.send_waiting()
    assert dmed == []
    clock[0] = clock[0].replace(hour=10, minute=5)
    svc.send_waiting()
    svc.send_waiting()
    assert dmed == ["d1"] and pushed[-1] == ["Sam"]


def test_a_countdown_is_not_sent_a_day_late(monkeypatch, dmed, pushed, clock):  # noqa: F811
    row = _profile(notification_categories=["event_reminder_1d"], quiet_hours_start=7, quiet_hours_end=6)
    monkeypatch.setattr(svc, "supabase", FakeSupabase([row]))
    svc.broadcast_category_dm("tok", "event_reminder_1d", "morgen")
    clock[0] = clock[0].replace(day=4, hour=6)
    svc.send_waiting()
    assert dmed == [] and svc._waiting == []


def test_starting_your_own_car_tells_the_driver_you_were_with(e):  # noqa: F811
    from app.routers import rides

    e.db["rides"] = [car("r", "Sam", ["Kim"]), car("new", "Kim", [])]
    tasks = BackgroundTasks()
    rides._leave_other_cars("new", "Kim", "Kim", tasks)
    for t in tasks.tasks:
        t.func(*t.args)
    assert e.ride("r")["passengers"] == ["Sam"]
    assert told(e) == [("sam", "Er rijdt iemand niet meer mee")]


# ── A day that comes later ──
def test_who_goes_already_hears_about_a_new_day_but_is_not_signed_up(e):  # noqa: F811
    e.me = "Ada"
    e.db["event_days"][0]["participants"] = ["Sam", "Kim"]
    assert e.c.post("/api/admin/events/ev/days", json={"date": "2099-07-11"}).status_code == 201
    assert told(e) == [("kim", "Er is een dag bij gekomen"), ("sam", "Er is een dag bij gekomen")]
    assert not e.db["event_days"][1].get("participants")
