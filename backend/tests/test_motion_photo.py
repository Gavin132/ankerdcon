from app.models.story import StoryPhoto


def _photo(url):
    return StoryPhoto(id="p", event_day_id="d", seq=1, uploaded_by="Sam", image_url=url, created_at="2026-12-10")


def test_a_motion_photo_has_a_clip_next_to_it():
    assert _photo("https://cdn/x/abc-live.jpg").motion_url == "https://cdn/x/abc-live.motion.mp4"
    assert _photo("https://cdn/x/abc.jpg").motion_url is None
    assert _photo("https://cdn/x/abc-live.jpg").media_type == "image"
