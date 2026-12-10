"""A receipt's lines (issue 110): each claimed by one member, whose share is the sum of their lines."""
from app import dependencies
from app.core import atomic
from tests.test_settlements_flow import env, shares  # noqa: F401  (env is a fixture)

_ITEMS = [{"id": "a", "label": "Pizza", "amount": 12.5}, {"id": "b", "label": "Cola", "amount": 3}]


def _bill(env, monkeypatch):
    fake, client, user, _ = env
    monkeypatch.setattr(dependencies, "supabase", fake)
    monkeypatch.setattr(atomic, "supabase", fake)
    body = {"paid_by": "Timo", "amount": 20, "description": "Eten", "date": "2026-09-25", "open_split": True,
            "shares": [], "receipt_items": _ITEMS}
    assert client.post("/api/expenses/", json=body).status_code == 201
    return fake, client, user, f"/api/expenses/{fake.db['expenses'][0]['id']}"


def test_claimed_lines_add_up_to_the_share(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _bill(env, monkeypatch)
    user["name"] = "Bob"
    assert client.put(f"{url}/items/a", json={"claim": True}).status_code == 204
    assert client.put(f"{url}/items/b", json={"claim": True}).status_code == 204
    assert set(shares(fake)) == {("Bob", 15.5)}
    user["name"] = "Frekkel"
    assert client.put(f"{url}/items/a", json={"claim": True}).status_code == 409
    assert client.put(f"{url}/my-share", json={"amount": 1}).status_code == 409
    user["name"] = "Bob"
    client.put(f"{url}/items/a", json={"claim": False})
    client.put(f"{url}/items/b", json={"claim": False})
    assert not shares(fake)


def test_lines_may_not_exceed_the_total(env, monkeypatch):  # noqa: F811
    fake, client, user, _ = env
    body = {"paid_by": "Timo", "amount": 10, "description": "x", "date": "2026-09-25", "open_split": True,
            "shares": [], "receipt_items": _ITEMS}
    assert client.post("/api/expenses/", json=body).status_code == 422
