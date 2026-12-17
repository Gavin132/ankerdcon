import os

import pytest

# Importing the app creates the Supabase client; tests never reach it.
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SECRET_KEY", "test")


@pytest.fixture(autouse=True)
def _no_remembered_saves():
    """The double-save guard remembers what was saved for a minute; each test starts without it."""
    from app.core.dedupe import forget_saves

    forget_saves()


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Every test client shares one address; the per-address limit must not add up across tests."""
    from app.core import security

    security._hits.clear()


@pytest.fixture(autouse=True)
def _fresh_message_budgets():
    from app.core.throttle import forget_budgets

    forget_budgets()
