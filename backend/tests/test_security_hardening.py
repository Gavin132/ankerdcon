"""Holes found in the second review: look-alike payment links, the server
being made to fetch internal addresses, and a read-only member who could not
switch push off."""
import asyncio

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.dependencies import viewer_may_write
from app.models.push import PushSubscriptionRequest
from app.routers.settlements import valid_payment_url
from app.services import geocoding_service as geo


@pytest.mark.parametrize("url", [
    "https://evil.example\\@tikkie.me/pay/1",
    "https://tikkie.me@evil.example/pay/1",
    "https://evil.example@tikkie.me/pay/1",
    "https://tikkie.me:8443/pay/1",
    "https://tikkie.me/pa y",
    "http://tikkie.me/pay/1",
])
def test_payment_link_tricks_are_refused(url):
    with pytest.raises(HTTPException):
        valid_payment_url(url)


def test_a_good_payment_link_is_stored_rebuilt():
    assert valid_payment_url(" https://Tikkie.me/pay/abc?x=1 ") == "https://tikkie.me/pay/abc?x=1"


@pytest.mark.parametrize("url", [
    "http://169.254.169.254/latest/meta-data",
    "http://localhost:8000/api/users",
    "https://minio:9000/bucket",
    "https://google.com.evil.example/maps",
    "https://www.google.com:8443/maps",
])
def test_maps_links_must_stay_on_google(url):
    with pytest.raises(ValueError):
        geo._check_maps_host(url)
    assert asyncio.run(geo.resolve_maps_url(url)) is None


def test_google_maps_hosts_pass():
    for url in ("https://maps.app.goo.gl/x", "https://www.google.com/maps/@1,2,3z", "https://consent.google.com/ml"):
        geo._check_maps_host(url)


@pytest.mark.parametrize("endpoint", [
    "http://fcm.googleapis.com/x", "https://minio:9000/x", "https://localhost/x",
    "https://fcm.googleapis.com.evil.example/x",
])
def test_push_endpoint_must_be_a_known_push_service(endpoint):
    with pytest.raises(ValidationError):
        PushSubscriptionRequest(endpoint=endpoint, keys={"p256dh": "a", "auth": "b"})


def test_a_real_push_endpoint_is_accepted():
    PushSubscriptionRequest(
        endpoint="https://fcm.googleapis.com/fcm/send/abc", keys={"p256dh": "a", "auth": "b"},
    )


def test_a_viewer_can_switch_push_off_everywhere():
    assert viewer_may_write("DELETE", "/api/push/subscriptions")
    assert not viewer_may_write("POST", "/api/push/subscriptions")


# ── Validation found in the second review ────────────────────────────────────

def test_colours_must_be_real_hex():
    from app.models.user import UpdatePreferencesRequest
    UpdatePreferencesRequest(color="#a1b")
    for bad in ("#zzzzzz", "#a;}b", "#<img", "#12345"):
        with pytest.raises(ValidationError):
            UpdatePreferencesRequest(color=bad)


def test_meal_price_accepts_comma_and_refuses_garbage():
    from app.routers.meals import _parse_cost
    assert _parse_cost("12,50") == 12.5
    assert _parse_cost("") == 0.0
    for bad in ("abc", "1.2.3", "nan", "-3", "99999"):
        with pytest.raises(HTTPException):
            _parse_cost(bad)


def test_ride_times_and_event_days_need_a_real_format():
    from app.models.admin import CreateEventDayRequest
    from app.models.rides import CreateRideRequest
    base = dict(direction="Inbound", vehicle_type="Car", driver="Sam", start_location="A", total_seats=3)
    CreateRideRequest(departure_time="2026-12-24T09:30", **base)
    with pytest.raises(ValidationError):
        CreateRideRequest(departure_time="morgen", **base)
    CreateEventDayRequest(date="2026-12-24")
    with pytest.raises(ValidationError):
        CreateEventDayRequest(date="24-12-2026")


def test_fetch_all_reads_every_page(monkeypatch):
    from app.core import paging

    monkeypatch.setattr(paging, "PAGE", 3)
    data = [{"id": i} for i in range(8)]

    class Q:
        def range(self, a, b):
            self.w = (a, b)
            return self

        def execute(self):
            class R:
                pass
            r = R()
            r.data = data[self.w[0]:self.w[1] + 1]
            return r

    assert paging.fetch_all(Q) == data
    assert paging.fetch_all(Q) == data  # a list that is an exact multiple of the page ends cleanly too



def test_amounts_and_currencies_are_checked_and_normalised():
    from app.models.expense import CreateExpenseRequest

    base = dict(paid_by="Sam", description="x", date="2026-09-25", shares=[{"participant": "Sam", "amount": 10}])
    assert CreateExpenseRequest(amount=10, currency="eur", **base).currency == "EUR"
    for bad in (dict(currency="EUR "), dict(currency="Euro"), dict(amount=float("nan")), dict(amount=float("inf"))):
        with pytest.raises(ValidationError):
            CreateExpenseRequest(**{"amount": 10, **base, **bad})



def test_message_budget_stops_a_flood_and_recovers():
    from app.core import throttle

    throttle.forget_budgets()
    for i in range(throttle.MAX_PER_WINDOW):
        throttle.spend_message_budget("Sam", now=1000.0 + i)
    with pytest.raises(HTTPException) as caught:
        throttle.spend_message_budget("Sam", now=1100.0)
    assert caught.value.status_code == 429
    throttle.spend_message_budget("Noor", now=1100.0)  # someone else is not affected
    throttle.spend_message_budget("Sam", now=1000.0 + throttle.WINDOW_SECONDS + 20)  # and the window passes


def test_a_bill_with_somebody_nobody_knows_is_refused(monkeypatch):
    from app.routers import expenses

    class _Q:
        def __init__(self, rows):
            self.rows = rows

        def select(self, *_a, **_k):
            return self

        def order(self, *_a, **_k):
            return self

        def range(self, a, b):
            rows = self.rows[a:b + 1]
            return type("R", (), {"execute": lambda _self: type("D", (), {"data": rows})()})()

    class _DB:
        def table(self, _name):
            return _Q([{"name": "Sam"}, {"name": "Noor"}])

    monkeypatch.setattr(expenses, "supabase", _DB())
    expenses._check_known_people(["Sam", "Noor"])
    with pytest.raises(HTTPException) as caught:
        expenses._check_known_people(["Sam", "Noorr"])
    assert caught.value.status_code == 400 and "Noorr" in caught.value.detail


class _SharesDB:
    """Just enough of the client for _undo_if_over: one table of shares that records what is done to it."""

    def __init__(self, rows):
        self.rows = rows
        self.log = []

    def table(self, _name):
        db = self

        class Q:
            def __init__(self):
                self.op = "select"
                self.payload = None
                self.key = None

            def select(self, *_a):
                return self

            def update(self, payload):
                self.op, self.payload = "update", payload
                return self

            def delete(self):
                self.op = "delete"
                return self

            def eq(self, column, value):
                if column == "id":
                    self.key = value
                return self

            def execute(self):
                if self.op == "update":
                    db.log.append(("update", self.key, self.payload))
                elif self.op == "delete":
                    db.log.append(("delete", self.key))
                return type("R", (), {"data": db.rows})()

        return Q()


def test_a_share_written_at_the_same_moment_as_another_is_taken_back_when_together_they_are_too_much(monkeypatch):
    from app.routers import expenses

    expense = {"amount": 10}
    # 6 and 6 on a bill of 10: both were told there was room.
    db = _SharesDB([{"id": "a", "amount": 6}, {"id": "b", "amount": 6}])
    monkeypatch.setattr(expenses, "supabase", db)
    with pytest.raises(HTTPException) as caught:
        expenses._undo_if_over(expense, "e1", None, [{"id": "b"}])
    assert caught.value.status_code == 409
    assert db.log == [("delete", "b")]

    db = _SharesDB([{"id": "a", "amount": 4}, {"id": "b", "amount": 6}])
    monkeypatch.setattr(expenses, "supabase", db)
    expenses._undo_if_over(expense, "e1", None, [{"id": "b"}])  # exactly the bill: fine
    assert db.log == []
