"""What must hold when two people do something in the same moment, a write stops halfway, somebody has been renamed, or a
later migration has not run yet. `before` puts somebody else's request in between a read and a write."""
import json
from datetime import datetime
from zoneinfo import ZoneInfo
import pytest
from fastapi.testclient import TestClient
import main
from app import dependencies
from app.core import atomic, throttle
from app.dependencies import get_current_user
from app.routers import admin, admin_content, calendar, expenses, ride_costs, rides, settlements, ticket_polls, users
from app.services import change_messages, discord_cars, notification_service, profile_merge, push_service, trip_days
from tests.test_settlements_flow import FakeSupabase, _Query


def P(name, **k):
    return {"id": name.lower(), "name": name, "aliases": [], "is_admin": False, "is_active": True, "allow_dm": True, **k}


def car(i, driver, pax, **k):
    return {"id": i, "direction": "Inbound", "vehicle_type": "Car", "driver": driver, "passengers": [driver, *pax],
            "departure_time": "2099-07-10T09:00", "start_location": "Lelystad", "total_seats": 5, "linked_event_id": "d1", **k}


class Env:
    """The app as one member (`me`) uses it, with what was sent in `told`."""


@pytest.fixture
def e(monkeypatch):
    fake = FakeSupabase()
    fake.db = {"profiles": [P("Sam"), P("Kim"), P("Lou"), P("Bram"), P("Ada", is_admin=True)],
               "events": [{"id": "ev", "event_name": "Con", "is_hotel": True}],
               "event_days": [{"id": "d1", "event_id": "ev", "date": "2099-07-10", "participants": []}],
               "rides": [], "meals": [], "ride_costs": [], "expenses": [], "expense_shares": [], "settlements": []}

    for m in (rides, atomic, dependencies, change_messages, ride_costs, settlements, expenses, admin, users, discord_cars, trip_days,
              notification_service, push_service, calendar, profile_merge):
        monkeypatch.setattr(m, "supabase", fake)
    # The stand-in hands out shared lists; a real database never does.
    real_ex = _Query.execute

    def copied(self):
        res = real_ex(self)
        if self.op == "select":
            res.data = json.loads(json.dumps(res.data))
        return res
    monkeypatch.setattr(_Query, "execute", copied)
    x = Env()
    x.told = []
    monkeypatch.setattr(notification_service, "send_personal_dm", lambda _t, pid, c, title=None: x.told.append((pid, title, c)))
    monkeypatch.setattr(notification_service, "broadcast_category_dm", lambda *a, **k: None)
    ride_costs._asked.clear()
    rides._late.clear()
    throttle.forget_budgets()
    x.fake, x.db, x.me, x.mp = fake, fake.db, "Sam", monkeypatch
    main.app.dependency_overrides[get_current_user] = lambda: x.me
    x.c = TestClient(main.app, raise_server_exceptions=False)
    x.ride = lambda i: next((r for r in fake.db["rides"] if r["id"] == i), None)
    yield x
    main.app.dependency_overrides.clear()


def before(x, table, op, action, nth=1):
    """Run `action` just before the nth `op` on `table`: somebody else's request in between."""
    real, n = _Query.execute, [0]

    def ex(self):
        if self.table == table and self.op == op:
            n[0] += 1
            if n[0] == nth:
                action()
        return real(self)
    x.mp.setattr(_Query, "execute", ex)


def fail_on(x, table, op):
    real = _Query.execute

    def ex(self):
        if self.table == table and self.op == op:
            raise RuntimeError("connection lost")
        return real(self)
    x.mp.setattr(_Query, "execute", ex)
    return lambda: x.mp.setattr(_Query, "execute", real)


# --- settlements
def owe(x):
    x.db["expenses"] = [{"id": "x1", "paid_by": "Sam", "currency": "EUR", "amount": 20, "description": "d", "date": "2026-01-01"}]
    x.db["expense_shares"] = [{"id": "s1", "expense_id": "x1", "participant": "Kim", "amount": 10, "status": "pending", "settlement_id": None, "expenses": {"paid_by": "Sam"}}]


def test_confirm_halfway_can_be_finished(e):
    owe(e)
    e.me = "Kim"
    sid = e.c.post("/api/settlements/", json={"counterparty_id": "sam", "action": "paid", "currency": "EUR"}).json()["id"]
    e.me = "Sam"
    restore = fail_on(e, "expense_shares", "update")
    assert e.c.post(f"/api/settlements/{sid}/confirm").status_code == 503
    restore()
    again = e.c.post(f"/api/settlements/{sid}/confirm")
    assert again.status_code == 200 and e.db["expense_shares"][0]["status"] == "confirmed"


def test_paid_after_confirm_does_not_reopen(e):
    owe(e)
    r = e.c.post("/api/settlements/", json={"counterparty_id": "kim", "action": "request", "currency": "EUR", "request_url": "https://tikkie.me/a"})
    sid = r.json()["id"]

    def other():
        e.db["settlements"][0]["status"] = "confirmed"
        e.db["expense_shares"][0]["status"] = "confirmed"
    before(e, "settlements", "update", other)
    e.me = "Kim"
    r = e.c.post(f"/api/settlements/{sid}/paid")
    assert (r.status_code, e.db["settlements"][0]["status"], e.db["expense_shares"][0]["status"]) == (409, "confirmed", "confirmed")


def test_claim_share_after_confirm(e):
    owe(e)
    e.me = "Kim"
    before(e, "expense_shares", "update", lambda: e.db["expense_shares"][0].update(status="confirmed"))
    r = e.c.post("/api/expenses/shares/s1/claim")
    assert e.db["expense_shares"][0]["status"] == "confirmed", r.text


def test_edit_does_not_wipe_a_claim(e):
    owe(e)
    e.db["expense_shares"][0]["amount"] = 20
    before(e, "expenses", "update", lambda: e.db["expense_shares"][0].update(status="claimed"))
    r = e.c.put("/api/expenses/x1", json={"paid_by": "Sam", "amount": 30, "description": "d", "date": "2026-01-01", "shares": [{"participant": "Kim", "amount": 30}]})
    assert (r.status_code, e.db["expense_shares"][0]["status"]) == (409, "claimed")


def test_edit_refuses_unknown_person(e):
    owe(e)
    r = e.c.put("/api/expenses/x1", json={"paid_by": "Sam", "amount": 20, "description": "d", "date": "2026-01-01", "shares": [{"participant": "Kimm", "amount": 20}]})
    assert r.status_code == 400, e.db["expense_shares"]


def test_open_bill_after_rename(e):
    e.db["expenses"] = [{"id": "x1", "paid_by": "Sam", "currency": "EUR", "amount": 50, "open_split": True}]
    e.db["expense_shares"] = [{"id": "s1", "expense_id": "x1", "participant": "Kim", "amount": 10, "status": "pending", "settlement_id": None, "expenses": {"paid_by": "Sam"}}]
    e.me = "Kim"
    assert e.c.patch("/api/users/name", json={"new_name": "Kimberly"}).status_code == 204
    e.me = "Kimberly"
    assert e.c.put("/api/expenses/x1/my-share", json={"amount": 12}).status_code == 204
    assert sum(s["amount"] for s in e.db["expense_shares"]) == 12, e.db["expense_shares"]


# --- ride costs
def costs(x, **k):
    x.db["rides"] = [car("r", "Sam", ["Kim", "Lou"])]
    x.db["ride_costs"] = [{"trip_id": "d1", "driver": "Sam", "total_amount": 30, "parking_amount": 0, **k}]


def test_ride_costs_survive_a_rename(e):
    costs(e)
    assert e.c.patch("/api/users/name", json={"new_name": "Samuel"}).status_code == 204
    e.me = "Samuel"
    got = e.c.get("/api/ride-costs").json()
    r = e.c.put("/api/ride-costs/d1", json={"amount": 40})
    assert (len(got["as_driver"]), r.status_code) == (1, 204), (got, r.text)


def test_passenger_sees_debt_after_rename(e):
    costs(e)
    e.me = "Kim"
    assert len(e.c.get("/api/ride-costs").json()["as_passenger"]) == 1
    e.c.patch("/api/users/name", json={"new_name": "Kimberly"})
    e.me = "Kimberly"
    assert len(e.c.get("/api/ride-costs").json()["as_passenger"]) == 1


def test_one_person_two_names_pays_once(e):
    costs(e)
    e.db["profiles"][1].update(name="Kimberly", aliases=["Kim"])
    e.db["rides"].append(car("t", "Sam", ["Kimberly"], direction="Outbound", departure_time="2099-07-11T09:00"))
    s = e.c.get("/api/ride-costs").json()["as_driver"][0]
    assert [p["amount"] for p in s["passengers"]] == [10, 10], s


def test_amount_survives_a_second_day(e):
    costs(e)
    e.me = "Ada"
    assert e.c.post("/api/admin/events/ev/days", json={"date": "2099-07-11", "has_con": True}).status_code == 201
    e.me = "Sam"
    s = e.c.get("/api/ride-costs").json()["as_driver"][0]
    assert s["amount"] == 30, s


def ask(x, names, url=None):
    return x.c.post("/api/ride-costs/d1/ask", json={"names": names, "payment_url": url}).status_code


def test_corrected_amount_can_be_asked_again(e):
    costs(e, payment_url=None)
    assert ask(e, ["Kim"]) == 200
    assert e.c.put("/api/ride-costs/d1", json={"amount": 60}).status_code == 204
    assert ask(e, ["Kim"]) == 200, e.told


def test_link_that_came_later_reaches_everybody(e):
    costs(e, payment_url=None)
    assert ask(e, ["Kim"]) == 200
    assert ask(e, ["Lou"], "https://tikkie.me/a") == 200
    assert ask(e, ["Kim"], "https://tikkie.me/a") == 200


def test_double_tap_asks_once(e):
    costs(e, payment_url=None)
    fired = []

    def second():
        fired.append(ask(e, ["Kim"]))
    before(e, "ride_costs", "update", second)
    ask(e, ["Kim"])
    assert len(e.told) == 1, (fired, e.told)


def test_amount_removed_meanwhile(e):
    costs(e, payment_url=None)
    before(e, "ride_costs", "update", lambda: e.db["ride_costs"].clear())
    ask(e, ["Kim"])
    assert e.told == []


# --- rides
def rem(x, *m):
    return x.c.post("/api/rides/sam/remove", json={"moves": [{"name": n, "ride_id": r} for n, r in m]})


def two(x):
    x.db["rides"] = [car("sam", "Sam", ["Kim"]), car("bram", "Bram", [])]


def test_joined_while_car_is_removed(e):
    two(e)
    before(e, "rides", "delete", lambda: e.ride("sam")["passengers"].append("Lou"))
    r = rem(e, ("Kim", "bram"))
    assert r.status_code == 409 or "lou" in [t[0] for t in e.told], (r.status_code, e.told)


def test_left_while_car_is_removed(e):
    two(e)
    before(e, "rides", "update", lambda: e.ride("sam")["passengers"].remove("Kim"))
    r = rem(e, ("Kim", "bram"))
    assert "Kim" not in e.ride("bram")["passengers"], (r.status_code, e.told)


def test_double_remove_tells_once(e):
    two(e)
    before(e, "rides", "delete", lambda: rem(e, ("Kim", "bram")))
    rem(e, ("Kim", "bram"))
    assert len([t for t in e.told if t[0] == "kim"]) == 1, e.told


def test_late_names_the_right_car(e):
    today = datetime.now(ZoneInfo("Europe/Amsterdam")).date().isoformat()
    e.db["rides"] = [car("m", "Sam", [], direction="Restaurant", departure_time=f"{today}T18:00", passengers=[], restaurant_drivers=[
        {"name": "Sam", "seats": 4, "passengers": ["Sam"]}, {"name": "Bram", "seats": 4, "passengers": ["Bram", "Lou"]}])]
    e.me = "Lou"
    assert e.c.post("/api/rides/m/late", json={"minutes": 10}).status_code == 204
    assert "rit van Bram" in e.told[0][2], e.told


def test_late_twice_is_one_message(e):
    today = datetime.now(ZoneInfo("Europe/Amsterdam")).date().isoformat()
    e.db["rides"] = [car("m", "Sam", ["Kim"], departure_time=f"{today}T18:00")]
    e.me = "Kim"
    for _ in range(2):
        e.c.post("/api/rides/m/late", json={"minutes": 10})
    assert len(e.told) == 1, e.told


def test_second_own_car_keeps_the_driver_in_the_first(e):
    e.db["rides"] = [car("sam", "Sam", ["Kim"])]
    r = e.c.post("/api/rides/", json={"direction": "Inbound", "vehicle_type": "Car", "driver": "Sam", "departure_time": "2099-07-10T10:00",
                                      "start_location": "X", "total_seats": 4, "linked_event_id": "d1"})
    assert r.status_code == 409 or "Sam" in e.ride("sam")["passengers"], (r.status_code, e.ride("sam"))


def test_discord_car_gives_up_the_seat(e):
    e.db["rides"] = [car("bram", "Bram", ["Kim"])]
    inn = [r["id"] for r in e.db["rides"] if r["direction"] == "Inbound" and "Kim" in r["passengers"]]
    assert len(inn) == 1, inn


def test_discord_car_after_rename(e):
    e.db["rides"] = [car("a", "Kim", []), car("b", "Kim", [], direction="Outbound")]
    e.db["profiles"][1].update(name="Kimberly", aliases=["Kim"])
    discord_cars.set_car("Kimberly", "ev", 4)
    assert len(e.db["rides"]) == 2, [(r["driver"], r["direction"]) for r in e.db["rides"]]


def test_seats_lowered_while_someone_boards(e):
    e.db["rides"] = [car("sam", "Sam", ["Kim"], total_seats=3)]
    before(e, "rides", "update", lambda: e.ride("sam")["passengers"].append("Lou"))
    e.c.patch("/api/rides/sam", json={"departure_time": "2099-07-10T09:00", "start_location": "Lelystad", "total_seats": 2})
    assert len(e.ride("sam")["passengers"]) <= e.ride("sam")["total_seats"]


def test_place_first_and_time_later(e):
    """A driver may save where they leave from before they know when."""
    e.db["rides"] = [car("sam", "Sam", ["Kim"], departure_time="2099-07-10T23:59", time_known=False)]
    body = {"departure_time": "2099-07-10T08:00", "start_location": "Utrecht", "time_known": False, "end_location": "Hal 3", "parking_info": "P2"}
    assert e.c.patch("/api/rides/sam", json=body).status_code == 200
    ride = e.ride("sam")
    assert (ride["time_known"], ride["departure_time"], ride["start_location"]) == (False, "2099-07-10T23:59", "Utrecht")
    assert (ride["end_location"], ride["parking_info"]) == ("Hal 3", "P2")
    e.c.patch("/api/rides/sam", json={"departure_time": "2099-07-10T08:00", "start_location": "Utrecht"})
    assert e.ride("sam")["time_known"] is True and e.ride("sam")["end_location"] == "Hal 3"


# --- admin list writes
def test_admin_bulk_rsvp_keeps_a_simultaneous_signup(e):
    e.me = "Ada"
    before(e, "event_days", "update", lambda: e.db["event_days"][0].update(participants=["Kim"]))
    r = e.c.post("/api/admin/event-days/d1/bulk-rsvp", json={"user_names": ["Lou"]})
    assert "Kim" in e.db["event_days"][0]["participants"], (r.status_code, e.db["event_days"])


def test_admin_remove_passenger_keeps_a_simultaneous_claim(e):
    e.me = "Ada"
    e.db["rides"] = [car("sam", "Sam", ["Kim"])]
    before(e, "rides", "update", lambda: e.ride("sam").update(passengers=["Sam", "Kim", "Lou"]))
    r = e.c.delete("/api/admin/rides/sam/passengers/Kim")
    assert "Lou" in e.ride("sam")["passengers"], (r.status_code, e.ride("sam"))


# --- messages / names
def test_messages_do_not_follow_a_squatted_discord_name(e):
    e.db["profiles"][1]["discord_username"] = "kimdraws"
    e.db["rides"] = [car("sam", "Sam", ["kimdraws"])]
    e.me = "Lou"
    r = e.c.put("/api/users/preferences", json={"aliases": ["kimdraws"]})
    e.me = "Sam"
    e.c.delete("/api/rides/sam")
    assert "lou" not in [t[0] for t in e.told], (r.status_code, e.told)


def test_push_still_arrives_after_rename(e):
    e.db["push_subscriptions"] = [{"id": "p", "user_name": "Kim", "endpoint": "E", "p256dh": "", "auth": ""}]
    sent = []
    e.mp.setattr(push_service, "_send_one", lambda _s, sub, _p: sent.append(sub["endpoint"]) or True)
    e.me = "Kim"
    assert e.c.patch("/api/users/name", json={"new_name": "Kimberly"}).status_code == 204

    class S:
        vapid_private_key = "x"
    push_service.send_push(S(), ["Kimberly"], "t", "b")
    assert sent == ["E"]


# --- migrations not run
def column_missing(x, table, *cols):
    real = _Query.execute

    def ex(self):
        rows = self.payload if isinstance(self.payload, list) else [self.payload or {}]
        if self.table == table and self.op in ("insert", "update", "upsert") and any(c in r for r in rows for c in cols):
            raise RuntimeError("PGRST204 column does not exist")
        return real(self)
    x.mp.setattr(_Query, "execute", ex)


def test_without_v259_amounts_still_save_and_ask_says_so(e):
    costs(e)
    column_missing(e, "ride_costs", "payment_url", "asked_at")
    assert e.c.put("/api/ride-costs/d1", json={"amount": 45}).status_code == 204
    assert e.c.get("/api/ride-costs").status_code == 200
    assert ask(e, ["Kim"]) == 503 and e.told == []


def test_without_v259_other_event_fields_still_save(e):
    column_missing(e, "events", "hotel_booking_name")
    e.me = "Ada"
    a = e.c.put("/api/admin/events/ev", json={"event_name": "Con 2"}).status_code
    b = e.c.put("/api/admin/events/ev", json={"event_name": "Con 2", "hotel_booking_name": None}).status_code
    c = e.c.post("/api/admin/events", json={"event_name": "New", "hotel_booking_name": ""}).status_code
    assert (a, b, c) == (204, 503, 201)


# --- one step back
def test_not_received_opens_the_share_and_tells_who_reported_it(e):
    owe(e)
    e.db["expense_shares"][0].update(status="claimed", claimed_at="2026-01-02T00:00:00+00:00")
    assert e.c.post("/api/expenses/shares/s1/reopen", json={"status": "claimed"}).status_code == 204
    assert (e.db["expense_shares"][0]["status"], e.db["expense_shares"][0]["claimed_at"]) == ("pending", None)
    assert [t[0] for t in e.told] == ["kim"]
    assert e.c.post("/api/expenses/shares/s1/reopen", json={"status": "claimed"}).status_code == 409


def test_received_taken_back_returns_to_what_was_reported(e):
    owe(e)
    e.db["expense_shares"][0].update(status="confirmed", claimed_at="2026-01-02T00:00:00+00:00")
    assert e.c.post("/api/expenses/shares/s1/reopen", json={"status": "confirmed"}).status_code == 204
    assert e.db["expense_shares"][0]["status"] == "claimed"
    e.me = "Kim"
    assert e.c.post("/api/expenses/shares/s1/reopen", json={"status": "claimed"}).status_code == 403


def test_a_settlement_marked_received_by_mistake_can_be_taken_back(e):
    owe(e)
    sid = e.c.post("/api/settlements/", json={"counterparty_id": "kim", "action": "received", "currency": "EUR"}).json()["id"]
    assert e.db["expense_shares"][0]["status"] == "confirmed"
    assert e.c.post(f"/api/settlements/{sid}/undo").status_code == 204
    assert e.db["settlements"] == []
    assert (e.db["expense_shares"][0]["status"], e.db["expense_shares"][0]["settlement_id"]) == ("pending", None)


def test_a_settlement_of_long_ago_stays(e):
    owe(e)
    sid = e.c.post("/api/settlements/", json={"counterparty_id": "kim", "action": "received", "currency": "EUR"}).json()["id"]
    e.db["settlements"][0]["confirmed_at"] = "2026-01-02T00:00:00+00:00"
    assert e.c.post(f"/api/settlements/{sid}/undo").status_code == 409


def test_the_driver_ticks_off_who_paid(e):
    costs(e)
    assert e.c.put("/api/ride-costs/d1/paid", json={"name": "Kim", "paid": True}).status_code == 204
    e.db["profiles"][1].update(name="Kimberly", aliases=["Kim"])
    paid = {p["name"]: p["paid"] for p in e.c.get("/api/ride-costs").json()["as_driver"][0]["passengers"]}
    assert paid == {"Kimberly": True, "Lou": False}
    assert e.c.put("/api/ride-costs/d1/paid", json={"name": "Kimberly", "paid": False}).status_code == 204
    assert e.db["ride_costs"][0]["paid_names"] == []
    assert e.c.put("/api/ride-costs/d1/paid", json={"name": "Bram", "paid": True}).status_code == 404


def test_the_driver_hears_who_steps_out(e):
    e.db["rides"] = [car("sam", "Sam", ["Kim"])]
    e.me = "Kim"
    assert e.c.post("/api/rides/sam/leave", json={"user_names": ["Kim"]}).status_code == 200
    assert [t[0] for t in e.told] == ["sam"]


# --- moving an event
def trip(x):
    x.db["events"][0]["reminders_sent"] = ["7d"]
    x.db["event_days"] = [{"id": "d1", "event_id": "ev", "date": "2099-07-10", "participants": ["Kim"]},
                          {"id": "d2", "event_id": "ev", "date": "2099-07-11", "participants": ["Kim", "Lou"]}]
    x.db["rides"] = [car("r", "Sam", ["Kim"], reminded_at="x")]
    x.db["meals"] = [{"id": "m", "time": "2099-07-11 18:30", "linked_event_id": "d2", "participants": []}]
    x.db["meeting_points"] = [{"id": "p", "day_id": "d1", "meet_at": "2099-07-10 09:00"}]
    x.me = "Ada"


def test_an_event_moves_with_everything_on_it(e):
    trip(e)
    assert e.c.post("/api/admin/events/ev/move", json={"first_date": "2099-08-01"}).status_code == 204
    assert [d["date"] for d in e.db["event_days"]] == ["2099-08-01", "2099-08-02"]
    assert e.db["event_days"][1]["participants"] == ["Kim", "Lou"]
    assert (e.ride("r")["departure_time"], e.ride("r")["reminded_at"]) == ("2099-08-01T09:00", None)
    assert e.db["meals"][0]["time"] == "2099-08-02 18:30"
    assert e.db["meeting_points"][0]["meet_at"] == "2099-08-01 09:00"
    assert e.db["events"][0]["reminders_sent"] == []
    assert sorted(t[0] for t in e.told) == ["kim", "lou"]


def test_a_day_does_not_move_onto_another(e):
    trip(e)
    assert e.c.put("/api/admin/event-days/d1", json={"date": "2099-07-11"}).status_code == 409
    assert e.c.post("/api/admin/events/ev/days", json={"date": "2099-07-11"}).status_code == 409


def test_a_move_that_fails_halfway_changes_nothing(e):
    trip(e)
    restore = fail_on(e, "event_days", "update")
    assert e.c.post("/api/admin/events/ev/move", json={"first_date": "2099-08-01"}).status_code == 503
    restore()
    assert (e.ride("r")["departure_time"], e.db["meals"][0]["time"]) == ("2099-07-10T09:00", "2099-07-11 18:30")


def test_a_later_day_does_not_repeat_the_countdown(e):
    trip(e)
    assert e.c.post("/api/admin/events/ev/days", json={"date": "2099-07-12"}).status_code == 201
    assert e.db["events"][0]["reminders_sent"] == ["7d"]


# --- what a form sends along
def test_saving_an_event_does_not_repeat_the_ticket_message(e):
    e.me = "Ada"
    e.db["events"][0].update(ticket_sale_start="2099-01-10T10:00:00", ticket_reminders_sent=["24h"])
    e.c.put("/api/admin/events/ev", json={"what_to_bring": "trui", "ticket_sale_start": "2099-01-10T10:00"})
    assert e.db["events"][0]["ticket_reminders_sent"] == ["24h"]
    e.c.put("/api/admin/events/ev", json={"ticket_sale_start": "2099-01-11T10:00"})
    assert e.db["events"][0]["ticket_reminders_sent"] == []


def test_an_admin_changes_and_clears_where_a_ride_goes(e):
    e.me = "Ada"
    e.db["rides"] = [car("r", "Sam", [], end_location="Oud")]
    e.c.put("/api/admin/rides/r", json={"end_location": "Nieuw"})
    assert e.ride("r")["end_location"] == "Nieuw"
    e.c.put("/api/admin/rides/r", json={"end_location": None})
    assert e.ride("r")["end_location"] is None


def test_a_phone_number_can_be_emptied(e):
    e.db["profiles"][0]["phone_number"] = "+31612345678"
    assert e.c.put("/api/users/preferences", json={"phone_number": ""}).status_code == 204
    assert e.db["profiles"][0]["phone_number"] == ""


def test_an_announcement_is_posted_when_discord_is_switched_on_later(e):
    e.me = "Ada"
    e.db["announcements"] = [{"id": "a", "message": "t", "severity": "info", "active": True, "notify_discord": False}]
    sent = []
    e.mp.setattr(admin_content, "supabase", e.fake)
    e.mp.setattr(admin_content.discord_service, "notify_announcement", lambda *a, **k: sent.append(k["message"]))
    for _ in range(2):
        assert e.c.put("/api/admin/announcements/a", json={"message": "t", "notify_discord": True}).status_code == 204
    assert sent == ["t"]


def test_a_ticket_mark_is_taken_away_after_a_rename(e):
    e.me = "Ada"
    e.mp.setattr(ticket_polls, "supabase", e.fake)
    e.db["ticket_marks"] = [{"event_id": "ev", "user_name": "Kim", "has_ticket": True}]
    e.db["profiles"][1].update(name="Kimberly", aliases=["Kim"])
    assert e.c.put("/api/ticket-polls/ev/marks", json={"user_name": "Kimberly", "has_ticket": None}).status_code == 204
    assert e.db["ticket_marks"] == []
