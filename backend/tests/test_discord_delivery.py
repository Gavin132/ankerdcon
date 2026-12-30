"""A DM says what became of it, and waits when Discord asks to slow down."""
import httpx
import pytest

from app.services import discord_bot


@pytest.fixture
def discord(monkeypatch):
    answers: list[httpx.Response] = []
    waited: list[float] = []
    client = httpx.Client
    monkeypatch.setattr(discord_bot.httpx, "Client", lambda **_: client(transport=httpx.MockTransport(lambda _r: answers.pop(0))))
    monkeypatch.setattr(discord_bot.time, "sleep", waited.append)
    return answers, waited


OPENED = (200, {"id": "c"})


@pytest.mark.parametrize("replies,outcome", [
    ([OPENED, (200, {})], "sent"),
    ([OPENED, (403, {"code": 50007})], "closed"),
    ([(401, {})], "token"),
    ([(500, {})], "failed"),
])
def test_the_outcome(discord, replies, outcome):
    discord[0].extend(httpx.Response(status, json=body) for status, body in replies)
    assert discord_bot.deliver_dm("t", "1", "hoi") == outcome


def test_waits_as_long_as_discord_asks(discord):
    answers, waited = discord
    answers.extend([httpx.Response(429, json={"retry_after": 0.4}), httpx.Response(200, json={"id": "c"}), httpx.Response(200, json={})])
    assert discord_bot.deliver_dm("t", "1", "hoi") == "sent"
    assert waited == [0.4]
