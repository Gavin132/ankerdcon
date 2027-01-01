from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.activity_emoji import activity_emoji
from app.core.dedupe import prevent_double_saves


def _app():
    made: list[dict] = []
    app = FastAPI()
    app.middleware("http")(prevent_double_saves())

    @app.post("/api/rides/", status_code=201)
    def create(body: dict):
        made.append(body)
        return {"n": len(made)}

    @app.delete("/api/rides/{ride_id}", status_code=204)
    def delete(ride_id: str):
        made.clear()

    return TestClient(app), made


def test_the_same_save_pressed_again_is_not_done_again():
    client, made = _app()
    first = client.post("/api/rides/", json={"to": "HMIA"}, headers={"Authorization": "a"})
    again = client.post("/api/rides/", json={"to": "HMIA"}, headers={"Authorization": "a"})
    assert (first.status_code, again.status_code, again.json()) == (201, 201, {"n": 1})
    assert len(made) == 1


def test_something_else_or_someone_else_is_saved():
    client, made = _app()
    client.post("/api/rides/", json={"to": "HMIA"}, headers={"Authorization": "a"})
    client.post("/api/rides/", json={"to": "Heroes"}, headers={"Authorization": "a"})
    client.post("/api/rides/", json={"to": "HMIA"}, headers={"Authorization": "b"})
    assert len(made) == 3


def test_it_can_be_added_again_after_a_deletion():
    client, made = _app()
    client.post("/api/rides/", json={"to": "HMIA"})
    client.delete("/api/rides/1")
    client.post("/api/rides/", json={"to": "HMIA"})
    assert len(made) == 1


def test_the_emoji_follows_the_activity():
    assert activity_emoji("Pizza avond", "Eten", True) == "🍕"
    assert activity_emoji("Zaterdag 14:00", "Groepsfoto") == "📸"
    assert activity_emoji("Bowlen", "Spel") == "🎳"
    assert activity_emoji("Etentje", None, True) == "🍽️"
    assert activity_emoji("Iets leuks", "Activiteit") == "🎯"
