"""Several people in one request (issue 107)."""
import pytest
from pydantic import ValidationError

from app.models.meal import RsvpRequest
from app.models.rides import ClaimSeatRequest


def test_one_name_or_a_list():
    assert ClaimSeatRequest(user_name="Sam").names == ["Sam"]
    assert RsvpRequest(user_names=["Sam", "Kim"]).names == ["Sam", "Kim"]


@pytest.mark.parametrize("body", [{}, {"user_name": "Sam", "user_names": ["Kim"]}, {"user_names": []}])
def test_neither_both_or_empty_is_refused(body):
    with pytest.raises(ValidationError):
        ClaimSeatRequest(**body)
