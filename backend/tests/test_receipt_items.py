"""A receipt's lines (issue 110): each claimed by one member, whose share is the sum of their lines."""
import pytest
from fastapi import HTTPException

from app import dependencies
from app.core import atomic
from app.routers import expenses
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


def test_an_admin_hands_lines_out_and_moves_them(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _bill(env, monkeypatch)
    expense_id = fake.db["expenses"][0]["id"]
    expenses.assign_receipt_item(expense_id, "a", "Bob")
    expenses.assign_receipt_item(expense_id, "b", "Bob")
    assert set(shares(fake)) == {("Bob", 15.5)}
    expenses.assign_receipt_item(expense_id, "a", "Frekkel")
    assert set(shares(fake)) == {("Bob", 3), ("Frekkel", 12.5)}
    expenses.assign_receipt_item(expense_id, "a", None)
    assert set(shares(fake)) == {("Bob", 3)}


def test_an_admin_cannot_move_a_line_that_is_paid_for(env, monkeypatch):  # noqa: F811
    fake, client, user, url = _bill(env, monkeypatch)
    expense_id = fake.db["expenses"][0]["id"]
    expenses.assign_receipt_item(expense_id, "a", "Bob")
    fake.db["expense_shares"][0]["status"] = "claimed"
    for to in ("Frekkel", None):
        with pytest.raises(HTTPException) as error:
            expenses.assign_receipt_item(expense_id, "a", to)
        assert error.value.status_code == 409
