from __future__ import annotations

from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator

# The push services browsers use. The server POSTs to the subscription's
# endpoint, so it must be one of these and never an address of our own.
PUSH_HOSTS = (
    "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com",
    "push.apple.com", "web.push.apple.com",
)


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=100)


class PushSubscriptionRequest(BaseModel):
    """The exact shape `PushSubscription.toJSON()` gives in the browser —
    passed straight through from `pushManager.subscribe()`."""
    endpoint: str = Field(max_length=1000)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _known_push_service(cls, value: str) -> str:
        parts = urlsplit(value)
        host = (parts.hostname or "").lower()
        if parts.scheme != "https" or parts.port not in (None, 443) or not any(
            host == h or host.endswith("." + h) for h in PUSH_HOSTS
        ):
            raise ValueError("Onbekende pushdienst.")
        return value


class UnsubscribeRequest(BaseModel):
    endpoint: str
