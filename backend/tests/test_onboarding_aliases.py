"""Nicknames: optional in onboarding, and typed in by an admin while adding a member."""
from test_admin_merge import env  # noqa: F401 (env is a fixture)

ONBOARDING = "/api/users/me/onboarding"


def profile(fake, name):
    return next(p for p in fake.db["profiles"] if p["name"] == name)


def test_onboarding_works_without_a_nickname(env):  # noqa: F811
    fake, client, user = env
    user["name"] = "Zoe"
    assert client.post(ONBOARDING, json={"allow_dm": True, "aliases": ["  "]}).status_code == 204
    assert client.post(ONBOARDING, json={"allow_dm": True, "aliases": ["Zoetje"]}).status_code == 204
    assert profile(fake, "Zoe")["aliases"] == ["Zoetje"]


def test_sending_none_keeps_what_an_admin_typed(env):  # noqa: F811
    fake, client, user = env
    user["name"] = "Timo"
    assert client.post(ONBOARDING, json={"allow_dm": True}).status_code == 204
    assert profile(fake, "Timo")["aliases"] == ["Tim"]


def test_a_new_member_gets_the_nicknames_an_admin_types(env):  # noqa: F811
    fake, client, _ = env
    created = client.post("/api/admin/users", json={"name": "Bo", "aliases": [" Bootje ", "Bootje", ""]})
    assert created.status_code == 201, created.text
    assert profile(fake, "Bo")["aliases"] == ["Bootje"]


def test_but_not_somebody_elses_name(env):  # noqa: F811
    fake, client, _ = env
    refused = client.post("/api/admin/users", json={"name": "Bo", "aliases": ["tim"]})
    assert refused.status_code == 409
    assert all(p["name"] != "Bo" for p in fake.db["profiles"])


def test_a_name_a_deleted_member_left_on_expenses_cannot_be_claimed(env):  # noqa: F811
    """Dave was deleted but his expenses still say 'Dave'. A new member taking that name would
    inherit what people owed him."""
    fake, client, user = env
    fake.db.setdefault("expenses", []).append({"id": "e1", "paid_by": "Dave"})
    fake.db.setdefault("expense_shares", []).append({"id": "s1", "participant": "Karel"})
    user["name"] = "Timo"
    assert client.patch("/api/users/name", json={"new_name": "Dave"}).status_code == 409
    assert client.patch("/api/users/name", json={"new_name": "karel"}).status_code == 409
    # A name nobody left behind is still free
    assert client.patch("/api/users/name", json={"new_name": "Timothy"}).status_code == 204
