"""Discord pictures that keep working: the address of an old picture stops existing, and what Supabase
knows is from the last login, so the bot asks Discord itself."""
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest

from app import dependencies as deps
from app.config import get_settings
from app.services import avatar_refresh, discord_bot

CDN = "https://cdn.discordapp.com/avatars"


class FakeSupabase:
    def __init__(self, rows):
        self.rows = rows
        self.updates: dict[str, dict] = {}
        self._payload: dict | None = None
        self._filters: dict = {}

    def table(self, _name):
        self._payload, self._filters = None, {}
        return self

    def select(self, *_):
        return self

    def update(self, payload):
        self._payload = payload
        return self

    def eq(self, column, value):
        self._filters[column] = value
        return self

    def execute(self):
        if self._payload is None:
            return SimpleNamespace(data=self.rows)
        assert self._filters["avatar_custom"] is False  # never over an upload made in the meantime
        self.updates[self._filters["id"]] = self._payload
        return SimpleNamespace(data=[])


def _row(key: str, **overrides) -> dict:
    return {
        "id": key, "name": key, "discord_id": f"d-{key}", "discord_username": key, "email": None,
        "avatar_url": f"{CDN}/d-{key}/old.png", "avatar_custom": False, **overrides,
    }


@pytest.fixture
def run(monkeypatch):
    def _run(rows, answers, token="bot"):
        fake, asked = FakeSupabase(rows), []

        def get_user(_client, _token, discord_id):
            asked.append(discord_id)
            answer = answers[discord_id]
            answer = answer.pop(0) if isinstance(answer, list) else answer
            if isinstance(answer, Exception):
                raise answer
            return answer if isinstance(answer, httpx.Response) else httpx.Response(200, json={"avatar": answer})

        monkeypatch.setattr(avatar_refresh, "supabase", fake)
        monkeypatch.setattr(avatar_refresh, "get_settings", lambda: SimpleNamespace(discord_bot_token=token))
        monkeypatch.setattr(discord_bot, "get_user", get_user)
        monkeypatch.setattr(avatar_refresh.time, "sleep", lambda _s: None)
        avatar_refresh.refresh_discord_avatars()
        return fake.updates, asked
    return _run


def test_a_changed_picture_gets_its_new_address(run):
    updates, _ = run([_row("jams"), _row("sam")], {"d-jams": "new", "d-sam": "a_moves"})
    assert updates["jams"]["avatar_url"] == f"{CDN}/d-jams/new.png"
    assert updates["sam"]["avatar_url"] == f"{CDN}/d-sam/a_moves.gif"
    assert "avatar_synced_at" in updates["jams"]


def test_an_unchanged_picture_is_only_marked_as_checked(run):
    updates, _ = run([_row("jams")], {"d-jams": "old"})
    assert list(updates["jams"]) == ["avatar_synced_at"]


def test_a_removed_picture_goes_and_the_standard_one_stays(run):
    standard = "https://cdn.discordapp.com/embed/avatars/3.png"
    updates, _ = run([_row("jams"), _row("sam", avatar_url=standard)], {"d-jams": None, "d-sam": None})
    assert updates["jams"]["avatar_url"] is None
    assert "avatar_url" not in updates["sam"]


def test_uploads_google_pictures_and_placeholders_are_left_alone(run):
    rows = [
        _row("own", avatar_custom=True, avatar_url="https://cdn.test/avatars/own/x.jpg"),
        _row("google", avatar_url="https://lh3.googleusercontent.com/a/x=s96-c"),
        _row("placeholder", discord_username=None, avatar_url=None),
        _row("unlinked", discord_id=None),
    ]
    assert run(rows, {}) == ({}, [])


def test_one_failure_does_not_stop_the_rest(run):
    rows = [_row("gone"), _row("slow"), _row("jams")]
    updates, _ = run(rows, {"d-gone": httpx.Response(404), "d-slow": httpx.ReadTimeout("slow"), "d-jams": "new"})
    assert list(updates) == ["jams"]


def test_it_waits_when_discord_asks_and_stops_when_refused(run):
    busy = httpx.Response(429, headers={"Retry-After": "1.5"})
    updates, asked = run([_row("jams")], {"d-jams": [busy, "new"]})
    assert updates["jams"]["avatar_url"].endswith("/new.png") and len(asked) == 2
    updates, asked = run([_row("jams"), _row("sam")], {"d-jams": httpx.Response(401), "d-sam": "new"})
    assert updates == {} and asked == ["d-jams"]


def test_one_member_can_be_refreshed_right_away(run, monkeypatch):
    run([], {})
    fake = FakeSupabase([_row("jams", avatar_url=None)])
    monkeypatch.setattr(avatar_refresh, "supabase", fake)
    monkeypatch.setattr(discord_bot, "get_user", lambda *_: httpx.Response(200, json={"avatar": "now"}))
    avatar_refresh.refresh_discord_avatar_of("jams")
    assert fake.updates["jams"]["avatar_url"] == f"{CDN}/d-jams/now.png"


def test_without_a_bot_nothing_happens(run):
    assert run([_row("jams")], {}, token="") == ({}, [])


# ── What a login brings along does not undo it ─────────────────────────────────

NOW = datetime.now(UTC)


def _identity(signed_in_at):
    return deps.VerifiedIdentity(
        discord_id="d1", discord_username="jams", discord_avatar=f"{CDN}/d1/from-login.png", discord_signed_in_at=signed_in_at,
    )


def _returning(monkeypatch, signed_in_at, **overrides):
    fake = FakeSupabase([])
    fake.execute = lambda: fake.updates.setdefault("all", []).append(fake._payload)
    monkeypatch.setattr(deps, "supabase", fake)
    monkeypatch.setattr(deps, "_verified_identity", lambda _uid: _identity(signed_in_at))
    row = {
        "name": "Jams", "is_active": True, "is_first_login": False, "discord_id": "d1", "discord_username": "jams",
        "email": "j@example.com", "avatar_url": f"{CDN}/d1/from-discord.png",
        "avatar_synced_at": (NOW - timedelta(hours=30)).isoformat(), **overrides,
    }
    deps._finalize_returning_user(row, "u1", get_settings())
    return fake.updates.get("all", [])


def test_the_picture_of_an_older_login_does_not_come_back(monkeypatch):
    # Regression: the address from a login of months ago (long gone at Discord) replaced a refreshed one.
    updates = _returning(monkeypatch, NOW - timedelta(days=90))
    assert [list(u) for u in updates] == [["avatar_synced_at"]]


def test_the_picture_of_a_newer_login_is_used(monkeypatch):
    updates = _returning(monkeypatch, NOW - timedelta(hours=1))
    assert updates[0]["avatar_url"] == f"{CDN}/d1/from-login.png"


def test_somebody_without_a_picture_is_not_checked_on_every_request(monkeypatch):
    assert _returning(monkeypatch, NOW - timedelta(days=90), avatar_url=None, avatar_synced_at=NOW.isoformat()) == []


@pytest.mark.parametrize(("signed_in", "brings_its_picture"), [(timedelta(days=90), False), (timedelta(minutes=5), True)])
def test_a_profile_found_by_its_discord_id_follows_the_same_rule(monkeypatch, signed_in, brings_its_picture):
    row = {
        "id": "p1", "name": "Jams", "is_active": True, "is_first_login": False, "discord_id": "d1", "discord_username": "jams",
        "avatar_url": f"{CDN}/d1/from-discord.png", "avatar_synced_at": (NOW - timedelta(hours=3)).isoformat(), "avatar_custom": False,
    }
    written = []
    fake = FakeSupabase([row])
    read = fake.execute
    fake.execute = lambda: written.append(fake._payload) if fake._payload else read()
    monkeypatch.setattr(deps, "supabase", fake)
    assert deps._resolve_discord_user(_identity(NOW - signed_in), "other-auth-id", get_settings()) == "Jams"
    assert [u["avatar_url"] for u in written] == ([f"{CDN}/d1/from-login.png"] if brings_its_picture else [])
