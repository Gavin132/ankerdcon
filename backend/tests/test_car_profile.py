"""The car on a profile: a short description and a colour."""

import pytest
from pydantic import ValidationError

from app.models.user import UpdatePreferencesRequest


def test_a_description_is_trimmed():
    assert UpdatePreferencesRequest(car_description="  Zwarte Opel Corsa ").car_description == "Zwarte Opel Corsa"


def test_a_description_can_be_cleared():
    assert UpdatePreferencesRequest(car_description="").car_description == ""


def test_a_description_has_a_limit():
    with pytest.raises(ValidationError):
        UpdatePreferencesRequest(car_description="x" * 41)


def test_a_colour_is_a_hex_colour():
    assert UpdatePreferencesRequest(car_color="#c0392b").car_color == "#c0392b"
    assert UpdatePreferencesRequest(car_color="").car_color == ""
    with pytest.raises(ValidationError):
        UpdatePreferencesRequest(car_color="red")
