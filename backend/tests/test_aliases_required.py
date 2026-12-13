"""Nicknames: asked for in onboarding, and typed in by an admin while adding a member."""
from test_admin_merge import env  # noqa: F401 (env is a fixture)

ONBOARDING = "/api/users/me/onboarding"


def profile(fake, name):
    return next(p for p in fake.db["profiles"] if p["name"] == name)


def test_onboarding_needs_a_nickname(env):  # noqa: F811
    fake, client, user = env
    user["name"] = "Zoe"
    refused = client.post(ONBOARDING, json={"allow_dm": True, "aliases": ["  "]})
    assert refused.status_code == 400
    assert "bijnaam" in refused.json()["detail"]
    assert client.post(ONBOARDING, json={"allow_dm": True, "aliases": ["Zoetje"]}).status_code == 204
    assert profile(fake, "Zoe")["aliases"] == ["Zoetje"]


def test_a_nickname_an_admin_gave_already_counts(env):  # noqa: F811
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
