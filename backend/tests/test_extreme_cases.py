"""What the review of extreme cases (January 2027) found: names, members who go, days that move, old screens, odd input."""
import json
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError

from app.core import atomic
from app.core.names import clean_name, name_key
from app.models.admin import AdminUpdateEventRequest, CreateEventDayRequest
from app.models.calendar import CreateHotelRoomRequest
from app.models.meal import CreateMealRequest, UpdateMealRequest
from app.models.user import UpdateNameRequest, UpdatePreferencesRequest
from app.routers import ticket_polls
from app.services import notification_service, reminder_scheduler, trip_days
from tests.test_same_moment import before, car, e  # noqa: F401
from tests.test_settlements_flow import _Query


def profile(x, name):
    return next(p for p in x.db["profiles"] if p["name"] == name)


def bill(x, payer, participant, status="pending", **k):
    x.db["expenses"] = [{"id": "x1", "paid_by": payer, "currency": "EUR"}]
    x.db["expense_shares"] = [{"id": "s1", "expense_id": "x1", "participant": participant, "amount": 20, "status": status, "settlement_id": None, **k}]


# ── Names ──
def test_an_old_name_with_money_under_it_cannot_be_taken_off(e):  # noqa: F811
    profile(e, "Sam")["aliases"] = ["Sammie", "S."]
    bill(e, "Kim", "Sammie")
    r = e.c.put("/api/users/preferences", json={"aliases": ["S."]})
    assert r.status_code == 409 and "Sammie kan niet weg" in r.json()["detail"]
    assert e.c.put("/api/users/preferences", json={"aliases": ["Sammie"]}).status_code == 204
    assert profile(e, "Sam")["aliases"] == ["Sammie"]


def test_an_admin_cannot_take_it_off_either_nor_hand_out_somebody_elses_name(e):  # noqa: F811
    e.me = "Ada"
    profile(e, "Sam")["aliases"] = ["Sammie"]
    bill(e, "Kim", "Sammie")
    assert e.c.put("/api/admin/users/sam", json={"aliases": []}).status_code == 409
    assert e.c.put("/api/admin/users/sam", json={"aliases": ["Sammie", "KIM"]}).status_code == 409
    assert e.c.put("/api/admin/users/sam", json={"aliases": ["Sammie", "Sammetje"]}).status_code == 204


def test_names_that_look_the_same_are_the_same():
    assert clean_name("  Sam\u00a0\u200b  de  Vries ") == "Sam de Vries"
    assert name_key("S\u0430m") == name_key("sam")  # a Cyrillic a
    with pytest.raises(ValidationError):
        UpdateNameRequest(new_name="Jij")
    with pytest.raises(ValidationError):
        UpdatePreferencesRequest(aliases=["a" * 1000])
    with pytest.raises(ValidationError):
        UpdatePreferencesRequest(aliases=[f"n{i}" for i in range(50)])


# ── Members who go ──
def test_somebody_with_open_money_is_not_deleted(e):  # noqa: F811
    e.me = "Ada"
    bill(e, "Kim", "Sam")
    r = e.c.delete("/api/admin/users/sam")
    assert r.status_code == 409 and "Kim" in r.json()["detail"]
    assert e.c.post("/api/admin/users/bulk-delete", json={"user_ids": ["sam", "lou"]}).status_code == 409
    assert {p["name"] for p in e.db["profiles"]} == {"Sam", "Kim", "Bram", "Ada"}
    e.db["expense_shares"][0]["status"] = "confirmed"
    assert e.c.delete("/api/admin/users/sam").status_code == 204


def test_a_debt_to_nobody_does_not_hold_it_back_and_the_phone_is_forgotten(e):  # noqa: F811
    e.me = "Ada"
    bill(e, "Long gone", "Sam")
    e.db["push_subscriptions"] = [{"user_name": "Sam", "endpoint": "a"}, {"user_name": "Kim", "endpoint": "b"}]
    assert e.c.delete("/api/admin/users/sam").status_code == 204
    assert [p["user_name"] for p in e.db["push_subscriptions"]] == ["Kim"]


def test_nobody_takes_their_own_admin_rights_away(e):  # noqa: F811
    e.me = "Ada"
    for body in ({"is_admin": False}, {"is_active": False}, {"is_viewer": True}):
        assert e.c.put("/api/admin/users/ada", json=body).status_code == 400
    assert e.c.put("/api/admin/users/ada", json={"bio": "hoi", "is_admin": True}).status_code == 204


def test_the_votes_of_somebody_who_leaves_go_unless_the_tickets_are_bought(e):  # noqa: F811
    e.me = "Ada"
    e.db["ticket_polls"] = [{"id": "p1", "status": "open"}, {"id": "p2", "status": "bought"}]
    e.db["ticket_votes"] = [{"poll_id": p, "voter": "Sam", "choice": "o1"} for p in ("p1", "p2")]
    e.db["transport_answers"] = [{"event_id": "ev", "user_name": "Sam", "answer": "lift"}]
    assert e.c.put("/api/admin/users/sam", json={"is_active": False}).status_code == 204
    assert [v["poll_id"] for v in e.db["ticket_votes"]] == ["p2"] and not e.db["transport_answers"]


# ── Days and events ──
@pytest.mark.parametrize("first", ["2099-07-11", "2099-07-09"])
def test_an_event_moves_by_less_than_its_length(e, first):  # noqa: F811
    """The database has each date once per event, which the stand-in does not check by itself."""
    e.me = "Ada"
    e.db["event_days"] = [{"id": f"d{i}", "event_id": "ev", "date": f"2099-07-1{i}", "participants": []} for i in (1, 0, 2)]
    real = _Query.execute

    def unique(self):
        res = real(self)
        if self.table == "event_days" and self.op == "update":
            dates = [d["date"] for d in e.db["event_days"]]
            assert len(set(dates)) == len(dates), f"two days on one date: {dates}"
        return res
    e.mp.setattr(_Query, "execute", unique)
    assert e.c.post("/api/admin/events/ev/move", json={"first_date": first}).status_code == 204
    start = date.fromisoformat(first)
    assert sorted(d["date"] for d in e.db["event_days"]) == [(start + timedelta(days=i)).isoformat() for i in range(3)]


def test_a_day_or_event_with_photos_stays(e):  # noqa: F811
    e.me = "Ada"
    e.db["story_photos"] = [{"id": "f1", "event_day_id": "d1"}]
    for path in ("event-days/d1", "events/ev"):
        r = e.c.delete(f"/api/admin/{path}")
        assert r.status_code == 409 and "1 foto" in r.json()["detail"]
    assert e.db["events"] and e.db["event_days"]


def test_who_was_signed_up_hears_that_a_day_is_gone(e):  # noqa: F811
    e.me = "Ada"
    e.db["event_days"] = [{"id": "d1", "event_id": "ev", "date": "2099-07-10", "participants": ["Kim"]},
                          {"id": "d0", "event_id": "ev", "date": "2020-07-10", "participants": ["Sam"]}]
    for day in ("d0", "d1"):
        assert e.c.delete(f"/api/admin/event-days/{day}").status_code == 204
    assert [(who, title) for who, title, _ in e.told] == [("kim", "Een dag gaat niet door")]


def test_an_activity_on_another_day_takes_its_cars_to_that_day(e):  # noqa: F811
    e.db["rides"] = [car("r", "Sam", [], direction="Restaurant", linked_meal_id="m1", departure_time="2099-07-10T18:00")]
    meal = {"id": "m1", "time": "2099-07-10T19:00", "linked_event_id": "d1"}
    trip_days.move_activity_cars(meal, {"time": "2099-07-11T19:00", "linked_event_id": "d2"})
    assert (e.ride("r")["departure_time"], e.ride("r")["linked_event_id"]) == ("2099-07-11T18:00", "d2")


# ── Old screens, same moment ──
def test_withdrawing_from_an_old_screen_keeps_what_was_paid(e):  # noqa: F811
    e.me = "Kim"
    bill(e, "Kim", "Sam", status="claimed", settlement_id="st")
    e.db["settlements"] = [{"id": "st", "from_user_id": "sam", "to_user_id": "kim", "status": "claimed", "amount": 20, "currency": "EUR"}]
    assert e.c.delete("/api/settlements/st?seen=requested").status_code == 409
    assert e.db["settlements"] and e.db["expense_shares"][0]["status"] == "claimed"
    assert e.c.delete("/api/settlements/st?seen=claimed").status_code == 204


def test_a_bill_somebody_paid_for_is_only_deleted_by_an_admin(e):  # noqa: F811
    e.me = "Kim"
    bill(e, "Kim", "Sam", status="confirmed")
    r = e.c.delete("/api/expenses/x1")
    assert r.status_code == 409 and "Sam heeft hier al voor betaald" in r.json()["detail"]
    e.db["expense_shares"][0]["participant"] = "Kim"  # the payer's own share is paid from the start
    assert e.c.delete("/api/expenses/x1").status_code == 204


def test_a_vote_while_the_poll_closes_does_not_stand(e):  # noqa: F811
    e.mp.setattr(ticket_polls, "supabase", e.fake)
    e.db["ticket_polls"] = [{"id": "p1", "event_id": "ev", "status": "open", "options": [{"id": "o1", "label": "Dag", "price": 5}]}]
    e.db["ticket_votes"] = []
    before(e, "ticket_votes", "upsert", lambda: e.db["ticket_polls"][0].update(status="closed"))
    assert e.c.put("/api/ticket-polls/ev/vote", json={"choice": "o1"}).status_code == 409
    assert e.db["ticket_votes"] == []


def test_a_long_receipt_does_not_go_in_the_address(e):  # noqa: F811
    lines = [{"id": f"regel-{i}", "label": "Pizza Margherita", "amount": 12.5, "claimed_by": None} for i in range(100)]
    e.db["expenses"] = [{"id": "x1", "receipt_items": lines}]
    e.mp.setattr(_Query, "filter", lambda *a: pytest.fail("the whole receipt went in the address"))

    def claim(items, _row):
        items[3]["claimed_by"] = "Sam"
        return items
    atomic.update_list("expenses", "x1", "receipt_items", claim, jsonb=True)
    assert json.loads(json.dumps(e.db["expenses"][0]["receipt_items"]))[3]["claimed_by"] == "Sam"


def test_a_payment_link_goes_when_the_amount_per_person_changes(e):  # noqa: F811
    e.db["rides"] = [car("r", "Sam", ["Kim", "Lou"])]
    e.db["ride_costs"] = [{"trip_id": "d1", "driver": "Sam", "total_amount": 30, "payment_url": "https://tikkie.me/x", "link_amount": 10}]
    sheet = lambda: e.c.get("/api/ride-costs").json()["as_driver"][0]  # noqa: E731
    assert (sheet()["passengers"][0]["amount"], sheet()["payment_url"]) == (10, "https://tikkie.me/x")
    e.db["rides"][0]["passengers"] = ["Sam", "Kim"]
    assert (sheet()["passengers"][0]["amount"], sheet()["payment_url"]) == (15, None)


# ── Around midnight, and after a server that was down ──
@pytest.mark.parametrize(("hours", "answer"), [(0.7, 204), (5, 204), (30, 400), (-30, 400)])
def test_later_works_for_a_ride_just_after_midnight(e, hours, answer):  # noqa: F811
    from app.routers import rides

    class Night(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2099, 7, 10, 23, 50, tzinfo=tz)
    e.mp.setattr(rides, "datetime", Night)
    leaves = datetime(2099, 7, 10, 23, 50, tzinfo=ZoneInfo("Europe/Amsterdam")) + timedelta(hours=hours)
    e.db["rides"] = [car("r", "Sam", ["Kim"], departure_time=leaves.strftime("%Y-%m-%dT%H:%M"))]
    assert e.c.post("/api/rides/r/late", json={"minutes": 10}).status_code == answer


@pytest.mark.parametrize(("hour", "sent"), [(8, ["event_reminder_day_of"]), (14, ["event_reminder_day_of"]), (3, []), (23, [])])
def test_a_missed_morning_sends_today_and_never_tomorrow(monkeypatch, hour, sent):
    import asyncio

    from tests.test_reminders import FakeDb
    got = []
    monkeypatch.setattr(notification_service, "broadcast_category_dm", lambda _t, category, _m: got.append(str(getattr(category, "value", category))))
    monkeypatch.setattr(reminder_scheduler, "get_settings", lambda: type("S", (), {"discord_bot_token": "t"})())
    monkeypatch.setattr(reminder_scheduler, "supabase", FakeDb(
        [{"id": "e1", "event_name": "Con", "location": "", "reminders_sent": ["7d"]}], [{"event_id": "e1", "date": "2099-07-10", "has_con": True}]))
    monkeypatch.setattr(reminder_scheduler, "_local_now", lambda: datetime(2099, 7, 10, hour, 0))
    asyncio.run(reminder_scheduler.check_and_send_reminders())
    assert got == sent


# ── Input ──
@pytest.mark.parametrize("make", [
    lambda: CreateEventDayRequest(date="2027-02-30"),
    lambda: CreateEventDayRequest(date="9999-12-31"),
    lambda: CreateMealRequest(meal_name="Diner", time="x"),
    lambda: UpdateMealRequest(time="2027-02-30T25:99"),
    lambda: UpdateMealRequest(cost=-50),
    lambda: UpdateMealRequest(cost=1e308),
    lambda: CreateHotelRoomRequest(capacity=0),
    lambda: CreateHotelRoomRequest(capacity=1_000_000),
    lambda: AdminUpdateEventRequest(ticket_types=[{"title": {"a": 1}, "price": "veel"}]),
    lambda: AdminUpdateEventRequest(location="x" * 100_000),
])
def test_what_cannot_be_is_refused(make):
    with pytest.raises(ValidationError):
        make()


def test_too_many_nicknames_is_a_dutch_sentence(e):  # noqa: F811
    r = e.c.put("/api/users/preferences", json={"aliases": [f"n{i}" for i in range(50)]})
    assert r.status_code == 422 and "maximaal 30 bijnamen" in json.dumps(r.json(), ensure_ascii=False)


def test_after_a_rename_you_still_place_your_own_car(monkeypatch):
    from app.routers import parking
    monkeypatch.setattr(parking, "_own_names", lambda _n: {"Sam", "Sammie"})
    monkeypatch.setattr(parking, "_is_admin", lambda _n: False)
    assert parking._can_manage("Sam", "ev", "Sammie")
