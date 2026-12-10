"""Open bills (issue 109): everyone fills in their own amount, never more than the total."""
from app import dependencies
from tests.test_settlements_flow import env, shares  # noqa: F401  (env is a fixture)


def _open(env, monkeypatch, **extra):
    fake, client, user, _ = env
    monkeypatch.setattr(dependencies, "supabase", fake)
    body = {"paid_by": "Timo", "amount": 30, "description": "Tickets", "date": "2026-09-25", "open_split": True, "shares": []}
    assert client.post("/api/expenses/", json=body | extra).status_code == 201
    return fake, client, user, f"/api/expenses/{fake.db['expenses'][0]['id']}"


def test_fill_in_change_and_remove(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _open(env, monkeypatch)
    user["name"] = "Bob"
    assert client.put(f"{url}/my-share", json={"amount": 12}).status_code == 204
    user["name"] = "Frekkel"
    assert client.put(f"{url}/my-share", json={"amount": 19}).status_code == 409
    assert client.put(f"{url}/my-share", json={"amount": 18}).status_code == 204
    assert set(shares(fake)) == {("Bob", 12.0), ("Frekkel", 18.0)}
    assert client.put(f"{url}/my-share", json={"amount": 0}).status_code == 204
    assert set(shares(fake)) == {("Bob", 12.0)}


def test_paid_amounts_are_fixed(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _open(env, monkeypatch)
    user["name"] = "Bob"
    client.put(f"{url}/my-share", json={"amount": 12})
    shares(fake)[("Bob", 12.0)]["status"] = "claimed"
    assert client.put(f"{url}/my-share", json={"amount": 5}).status_code == 409


def test_payment_link_must_be_a_known_provider(env, monkeypatch):  # noqa: F811
    fake, client, user, _ = env
    body = {"paid_by": "Timo", "amount": 3, "description": "x", "date": "2026-09-25", "open_split": True,
            "payment_url": "https://evil.example/pay"}
    assert client.post("/api/expenses/", json=body).status_code == 400
