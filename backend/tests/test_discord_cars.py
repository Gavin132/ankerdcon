"""Registering a car with a seats button in Discord (issue 113)."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

import main
from app.config import get_settings
from app.dependencies import get_admin_user
from app.routers import discord_interactions, ticket_polls
from app.services import discord_cars, discord_polls
from tests.test_settlements_flow import FakeSupabase

_KEY = Ed25519PrivateKey.generate()
_PUBLIC = _KEY.public_key().public_bytes_raw().hex()


class _Ok:
    def raise_for_status(self):
        pass


@pytest.fixture
def env(monkeypatch):
    fake = FakeSupabase()
    fake.db = {
        "profiles": [{"name": "Sam", "discord_id": "1", "is_active": True, "is_viewer": False}],
        "events": [{"id": "e1", "event_name": "HMIA", "location": "Expo", "is_hotel": True, "hotel_location": "Hotel"}],
        "event_days": [
            {"id": "d2", "event_id": "e1", "date": "13-06-2027", "participants": ["Sam"]},
            {"id": "d1", "event_id": "e1", "date": "12-06-2027", "participants": ["Sam", "Kim"]},
        ],
        "rides": [],
    }
    for module in (discord_interactions, discord_cars, discord_polls, ticket_polls):
        monkeypatch.setattr(module, "supabase", fake)
    calls = {"patch": [], "post": []}
    monkeypatch.setattr(discord_cars.requests, "patch", lambda url, **kw: (calls["patch"].append((url, kw["json"])), _Ok())[1])
    monkeypatch.setattr(discord_cars.requests, "post", lambda url, **kw: (calls["post"].append((url, kw["json"])), _Ok())[1])
    settings = get_settings().model_copy(update={
        "discord_public_key": _PUBLIC, "discord_bot_token": "x", "discord_poll_channel_id": "chan"})
    main.app.dependency_overrides[get_settings] = lambda: settings
    main.app.dependency_overrides[get_admin_user] = lambda: "Admin"
    client = TestClient(main.app)

    def press(choice, user="1"):
        body = json.dumps({"type": 3, "channel_id": "c", "message": {"id": "m"}, "member": {"user": {"id": user}},
                           "data": {"custom_id": f"cc:e1:{choice}"}}).encode()
        return client.post("/api/discord/interactions", content=body, headers={
            "X-Signature-Ed25519": _KEY.sign(b"1" + body).hex(), "X-Signature-Timestamp": "1"}).json()

    yield fake, client, press, calls
    main.app.dependency_overrides.pop(get_settings, None)
    main.app.dependency_overrides.pop(get_admin_user, None)


def test_a_button_registers_a_car_there_and_back(env):
    fake, _, press, calls = env
    assert "4 plekken" in press("4")["data"]["content"]
    rides = fake.db["rides"]
    heen = next(r for r in rides if r["direction"] == "Inbound")
    terug = next(r for r in rides if r["direction"] == "Outbound")
    # Heen on the first day by date (not by row order), Terug on the last.
    assert heen["linked_event_id"] == "d1" and terug["linked_event_id"] == "d2"
    assert heen["driver"] == "Sam" and heen["total_seats"] == 4 and heen["passengers"] == ["Sam"]
    assert heen["time_known"] is False and heen["departure_time"] == "2027-06-12T23:59"
    assert heen["end_location"] == "Expo" and terug["start_location"] == "Expo"
    # The message is edited with the counts, and never names anybody.
    content = calls["patch"][-1][1]["content"]
    assert "**za 12 jun:** heen 1 auto · 4 plekken" in content and "Sam" not in content
    assert "**zo 13 jun:** terug 1 auto · 4 plekken" in content


def test_pressing_another_number_changes_the_seats(env):
    fake, _, press, _ = env
    press("4")
    press("6")
    assert [r["total_seats"] for r in fake.db["rides"]] == [6, 6]


def test_not_bringing_it_removes_the_car(env):
    fake, _, press, _ = env
    press("3")
    assert "weggehaald" in press("none")["data"]["content"]
    assert fake.db["rides"] == []


def test_a_car_with_passengers_is_not_shrunk_or_removed(env):
    fake, _, press, _ = env
    press("4")
    fake.db["rides"][0]["passengers"] = ["Sam", "Kim", "Lou"]
    assert "3 mensen" in press("2")["data"]["content"]
    assert "Haal je rit weg" in press("none")["data"]["content"]
    assert fake.db["rides"][0]["total_seats"] == 4 and len(fake.db["rides"]) == 2


def test_somebody_unknown_registers_nothing(env):
    fake, _, press, _ = env
    reply = press("4", user="999")
    assert reply["data"]["flags"] == 64 and fake.db["rides"] == []


def test_a_broken_button_is_refused(env):
    fake, _, press, _ = env
    assert "werkt niet meer" in press("9")["data"]["content"]
    assert fake.db["rides"] == []


def test_an_admin_posts_the_message_with_every_button(env):
    _, client, _, calls = env
    assert client.post("/api/discord/car-call/d1").status_code == 204
    url, body = calls["post"][0]
    assert url.endswith("/channels/chan/messages")
    ids = [b["custom_id"] for row in body["components"] for b in row["components"]]
    assert ids == [f"cc:e1:{n}" for n in range(2, 8)] + ["cc:e1:lift", "cc:e1:self", "cc:e1:unsure", "cc:e1:none"]
    # Discord takes five buttons in a row and five rows.
    assert all(1 <= len(row["components"]) <= 5 for row in body["components"])
    assert "**za 12 jun:** geen auto’s" in body["content"] and "2 mensen gaan mee" in body["content"]


def test_a_member_who_comes_one_day_drives_on_that_day(env):
    fake, _, press, calls = env
    fake.db["event_days"][0]["participants"] = ["Sam"]  # d2
    fake.db["event_days"][1]["participants"] = ["Kim"]  # d1
    press("4")
    assert [r["linked_event_id"] for r in fake.db["rides"]] == ["d2", "d2"]
    content = calls["patch"][-1][1]["content"]
    assert "**za 12 jun:** geen auto’s" in content
    assert "**zo 13 jun:** heen 1 auto · 4 plekken | terug 1 auto · 4 plekken" in content


def test_without_a_hotel_the_car_goes_there_and_back_on_every_day(env):
    fake, _, press, _ = env
    fake.db["events"][0]["is_hotel"] = False
    reply = press("4")
    legs = sorted((r["linked_event_id"], r["direction"]) for r in fake.db["rides"])
    assert legs == [("d1", "Inbound"), ("d1", "Outbound"), ("d2", "Inbound"), ("d2", "Outbound")]
    assert "za 12 jun en zo 13 jun" in reply["data"]["content"]


def test_pressing_again_adds_the_days_that_were_missing(env):
    fake, _, press, _ = env
    fake.db["events"][0]["is_hotel"] = False
    # What an earlier press made: there on the first day, back on the second.
    fake.db["rides"] = [
        {"id": "a", "driver": "Sam", "vehicle_type": "Car", "direction": "Inbound", "linked_event_id": "d1", "total_seats": 4, "passengers": ["Sam"]},
        {"id": "b", "driver": "Sam", "vehicle_type": "Car", "direction": "Outbound", "linked_event_id": "d2", "total_seats": 4, "passengers": ["Sam"]},
    ]
    press("5")
    assert len(fake.db["rides"]) == 4
    assert {r["total_seats"] for r in fake.db["rides"]} == {5}


def test_i_do_not_know_yet_is_remembered_counted_and_never_named_in_discord(env):
    fake, client, press, calls = env
    fake.db["car_call_unsure"] = []
    assert "Genoteerd" in press("unsure")["data"]["content"]
    assert fake.db["car_call_unsure"] == [{"event_id": "e1", "user_name": "Sam"}]
    content = calls["patch"][-1][1]["content"]
    assert "**Weten het nog niet:** 1" in content and "Sam" not in content
    # An admin sees who.
    assert client.get("/api/discord/car-call/d1/unsure").json() == {"unsure": ["Sam"]}


def test_deciding_ends_not_knowing_yet(env):
    fake, client, press, _ = env
    fake.db["car_call_unsure"] = []
    press("unsure")
    press("4")
    assert fake.db["car_call_unsure"] == []
    assert client.get("/api/discord/car-call/d1/unsure").json() == {"unsure": []}
    # With a car there is nothing left to be unsure about.
    assert "al een auto" in press("unsure")["data"]["content"]
    press("none")
    fake.db["car_call_unsure"] = []
    press("unsure")
    press("none")
    assert fake.db["car_call_unsure"] == []


def test_looking_for_a_lift_is_the_answer_under_vervoer_and_is_counted(env):
    fake, _, press, calls = env
    assert "je zoekt een lift." in press("lift")["data"]["content"]
    assert [(a["user_name"], a["direction"], a["answer"]) for a in fake.db["transport_answers"]] == [
        ("Sam", "Inbound", "lift"), ("Sam", "Outbound", "lift")]
    content = calls["patch"][-1][1]["content"]
    assert "**Zoeken nog een lift:** 1" in content and "Sam" not in content
    # Changing your mind changes the answer, it does not add one.
    assert "regelt het zelf" in press("self")["data"]["content"]
    assert {a["answer"] for a in fake.db["transport_answers"]} == {"self"} and len(fake.db["transport_answers"]) == 2
    assert "Zoeken nog een lift" not in calls["patch"][-1][1]["content"]


def _seat(ride_id, direction, day, *people):
    return {"id": ride_id, "driver": "Kim", "vehicle_type": "Car", "direction": direction, "linked_event_id": day,
            "total_seats": 4, "passengers": ["Kim", *people]}


def test_only_the_way_without_a_seat_is_asked_for(env):
    fake, _, press, calls = env
    fake.db["profiles"][0]["aliases"] = ["Sammie"]
    fake.db["rides"] = [_seat("a", "Inbound", "d1", "Sammie")]
    assert "voor de terugweg" in press("lift")["data"]["content"]
    assert [a["direction"] for a in fake.db["transport_answers"]] == ["Outbound"]
    # With a seat back as well nobody has to look any more.
    fake.db["rides"].append(_seat("b", "Outbound", "d2", "Sam"))
    assert "al een plek" in press("lift")["data"]["content"]
    assert "Zoeken nog een lift" not in calls["patch"][-1][1]["content"]


def test_without_a_hotel_a_seat_on_one_day_leaves_the_other_day_open(env):
    fake, _, press, calls = env
    fake.db["events"][0]["is_hotel"] = False
    fake.db["rides"] = [_seat("a", "Inbound", "d1", "Sam"), _seat("b", "Outbound", "d1", "Sam")]
    press("lift")
    assert "**Zoeken nog een lift:** 1" in calls["patch"][-1][1]["content"]


def test_a_driver_does_not_look_for_a_lift(env):
    fake, _, press, _ = env
    press("4")
    assert "al een auto" in press("lift")["data"]["content"]
    assert not fake.db.get("transport_answers")


def test_an_answer_and_not_knowing_yet_replace_each_other(env):
    fake, client, press, _ = env
    press("unsure")
    press("self")
    assert fake.db["car_call_unsure"] == []
    press("unsure")
    assert fake.db["transport_answers"] == []
    # Answered in the app afterwards: no longer undecided for the admins either.
    fake.db["transport_answers"] = [{"event_id": "e1", "user_name": "Sam", "direction": "Inbound", "answer": "lift"}]
    assert client.get("/api/discord/car-call/d1/unsure").json() == {"unsure": []}
