"""Holes found in the second review: look-alike payment links, the server
being made to fetch internal addresses, and a read-only member who could not
switch push off."""
import asyncio

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.dependencies import viewer_may_write
from app.models.push import PushSubscriptionRequest
from app.routers.settlements import valid_payment_url
from app.services import geocoding_service as geo


@pytest.mark.parametrize("url", [
    "https://evil.example\\@tikkie.me/pay/1",
    "https://tikkie.me@evil.example/pay/1",
    "https://evil.example@tikkie.me/pay/1",
    "https://tikkie.me:8443/pay/1",
    "https://tikkie.me/pa y",
    "http://tikkie.me/pay/1",
])
def test_payment_link_tricks_are_refused(url):
    with pytest.raises(HTTPException):
        valid_payment_url(url)


def test_a_good_payment_link_is_stored_rebuilt():
    assert valid_payment_url(" https://Tikkie.me/pay/abc?x=1 ") == "https://tikkie.me/pay/abc?x=1"


@pytest.mark.parametrize("url", [
    "http://169.254.169.254/latest/meta-data",
    "http://localhost:8000/api/users",
    "https://minio:9000/bucket",
    "https://google.com.evil.example/maps",
    "https://www.google.com:8443/maps",
])
def test_maps_links_must_stay_on_google(url):
    with pytest.raises(ValueError):
        geo._check_maps_host(url)
    assert asyncio.run(geo.resolve_maps_url(url)) is None


def test_google_maps_hosts_pass():
    for url in ("https://maps.app.goo.gl/x", "https://www.google.com/maps/@1,2,3z", "https://consent.google.com/ml"):
        geo._check_maps_host(url)


@pytest.mark.parametrize("endpoint", [
    "http://fcm.googleapis.com/x", "https://minio:9000/x", "https://localhost/x",
    "https://fcm.googleapis.com.evil.example/x",
])
def test_push_endpoint_must_be_a_known_push_service(endpoint):
    with pytest.raises(ValidationError):
        PushSubscriptionRequest(endpoint=endpoint, keys={"p256dh": "a", "auth": "b"})


def test_a_real_push_endpoint_is_accepted():
    PushSubscriptionRequest(
        endpoint="https://fcm.googleapis.com/fcm/send/abc", keys={"p256dh": "a", "auth": "b"},
    )


def test_a_viewer_can_switch_push_off_everywhere():
    assert viewer_may_write("DELETE", "/api/push/subscriptions")
    assert not viewer_may_write("POST", "/api/push/subscriptions")
