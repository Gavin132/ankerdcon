"""Member-typed text has a maximum length (issue 94)."""
import pytest
from pydantic import ValidationError

from app.models.cosplay import CreateCosplayRequest
from app.models.expense import CreateExpenseRequest


def test_too_long_is_refused():
    with pytest.raises(ValidationError):
        CreateCosplayRequest.model_validate({"user_name": "Sam", "character_name": "x" * 101, "event_day_ids": []})
    with pytest.raises(ValidationError):
        CreateExpenseRequest(paid_by="Sam", amount=1, description="x" * 121, date="2026-01-01",
                             shares=[{"participant": "Sam", "amount": 1}])
