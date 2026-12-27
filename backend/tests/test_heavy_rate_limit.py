"""Reads that go through the whole photo bucket or build a zip have a lower limit of their own."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.core import security


def test_a_heavy_read_runs_out_first_and_leaves_the_rest_alone(monkeypatch):
    monkeypatch.setattr(security, "_HEAVY_PER_MINUTE", 2)
    app = FastAPI()
    app.middleware("http")(security.rate_limit(Settings(rate_limit_per_minute=100, _env_file=None)))
    for path in ("/api/admin/cdn", "/api/admin/users"):
        app.get(path)(lambda: "ok")
    client = TestClient(app)
    assert [client.get("/api/admin/cdn").status_code for _ in range(3)] == [200, 200, 429]
    assert client.get("/api/admin/users").status_code == 200
