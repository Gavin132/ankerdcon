"""Editing a bill (issue 89): the text can always change, the money only while nobody else has paid."""
from app import dependencies
from tests.test_settlements_flow import add_expense, env, shares  # noqa: F401  (env is a fixture)


def _body(amount, participants, description="x", payer="Timo"):
    each = round(amount / len(participants), 2)
    return {"paid_by": payer, "amount": amount, "description": description, "date": "2026-09-25",
            "shares": [{"participant": p, "amount": each} for p in participants]}


def _expense(env):
    fake, client, user, _ = env
    add_expense(client, user, "Timo", 30, ["Timo", "Bob", "Frekkel"])
    return fake, client, user, f"/api/expenses/{fake.db['expenses'][0]['id']}"


def test_payer_changes_the_split(env):  # noqa: F811
    fake, client, user, url = _expense(env)
    bob_row = shares(fake)[("Bob", 10.0)]["id"]
    assert client.put(url, json=_body(20, ["Timo", "Bob"])).status_code == 204
    assert set(shares(fake)) == {("Timo", 10.0), ("Bob", 10.0)}
    assert shares(fake)[("Bob", 10.0)]["id"] == bob_row
    assert shares(fake)[("Timo", 10.0)]["status"] == "confirmed"


def test_once_someone_paid_only_the_text_changes(env):  # noqa: F811
    fake, client, user, url = _expense(env)
    shares(fake)[("Bob", 10.0)]["status"] = "claimed"
    assert client.put(url, json=_body(60, ["Timo", "Bob", "Frekkel"])).status_code == 409
    assert client.put(url, json=_body(30, ["Timo", "Bob", "Frekkel"], "Parkeren")).status_code == 204
    assert fake.db["expenses"][0]["description"] == "Parkeren"
    assert shares(fake)[("Bob", 10.0)]["status"] == "claimed"


def test_only_the_payer_may_edit(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _expense(env)
    monkeypatch.setattr(dependencies, "supabase", fake)
    user["name"] = "Bob"
    assert client.put(url, json=_body(30, ["Timo", "Bob", "Frekkel"], "Mine now")).status_code == 403
