import pytest
from pydantic import ValidationError

from app.models.rides import CreateRideRequest

_CAR = {"direction": "Inbound", "vehicle_type": "Car", "driver": "Sam", "departure_time": "2026-12-30T23:59", "total_seats": 5}


def test_a_car_without_a_time_may_leave_the_start_open():
    assert CreateRideRequest(**_CAR, time_known=False, start_location="").start_location == ""


def test_a_ride_with_a_time_needs_a_start():
    with pytest.raises(ValidationError):
        CreateRideRequest(**_CAR, start_location=" ")
