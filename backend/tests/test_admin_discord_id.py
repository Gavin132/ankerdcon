"""An admin can type a Discord ID on a placeholder after it was made, so its first login lands on it."""
from test_admin_merge import env, placeholder, real  # noqa: F401 (env is a fixture)

ID = "123456789012345678"


def put(client, user_id, discord_id):
    return client.put(f"/api/admin/users/{user_id}", json={"discord_id": discord_id})


def stored(fake, user_id):
    return next(p for p in fake.db["profiles"] if p["id"] == user_id).get("discord_id")


def test_add_correct_and_remove_on_a_placeholder(env):  # noqa: F811
    fake, client, _ = env
    assert put(client, "p", f" {ID} ").status_code == 204
    assert stored(fake, "p") == ID
    assert put(client, "p", "").status_code == 204
    assert stored(fake, "p") is None


def test_refused_for_someone_who_has_logged_in(env):  # noqa: F811
    fake, client, _ = env
    response = put(client, "t", ID)
    assert response.status_code == 400
    assert "al ingelogd" in response.json()["detail"]
    assert stored(fake, "t") is None


def test_refused_when_another_profile_has_it(env):  # noqa: F811
    fake, client, _ = env
    fake.db["profiles"] += [placeholder("o", "Otto", discord_id=ID), real("v", "Vic")]
    response = put(client, "p", ID)
    assert response.status_code == 409
    assert "Otto" in response.json()["detail"]
    assert stored(fake, "p") is None


def test_something_that_is_no_discord_id_is_refused(env):  # noqa: F811
    _, client, _ = env
    assert put(client, "p", "pip#1234").status_code == 422
