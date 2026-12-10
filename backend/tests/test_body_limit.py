"""How large a request may be, per route. A story video was refused by the general limit
before the story route could apply its own (issue 98)."""
import pytest

from app.core.security import MAX_BODY_BYTES, VIDEO_BODY_BYTES, _body_limit
from app.routers.stories import _VIDEO_MAX_BYTES

DAY = "22222222-2222-2222-2222-222222222222"


def test_a_story_video_fits():
    assert _body_limit("POST", f"/api/stories/{DAY}") == VIDEO_BODY_BYTES > _VIDEO_MAX_BYTES


@pytest.mark.parametrize("method,path", [
    ("PUT", f"/api/stories/{DAY}/seen"),
    ("POST", f"/api/stories/{DAY}/seen"),
    ("DELETE", "/api/stories/photos/1"),
    ("POST", "/api/cosplays/1/images"),
])
def test_everything_else_keeps_the_small_limit(method, path):
    assert _body_limit(method, path) == MAX_BODY_BYTES
