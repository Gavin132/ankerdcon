"""A HEIC photo is stored as a JPEG, so everyone can see it."""
import io

import pillow_heif
import pytest
from fastapi import HTTPException
from PIL import Image

from app.core.heic import heic_to_jpeg, is_heic
from app.routers import stories


def _heic(size=(64, 32), exif: bytes | None = None) -> bytes:
    out = io.BytesIO()
    pillow_heif.from_pillow(Image.new("RGB", size, "red")).save(out, **({"exif": exif} if exif else {}))
    return out.getvalue()


def _turned_with_gps() -> bytes:
    exif = Image.Exif()
    exif[0x0112] = 6  # turned a quarter
    exif[0x8825] = {2: (52.0, 5.0, 0.0)}  # where it was taken
    return _heic(exif=exif.tobytes())


def test_recognised_by_its_bytes():
    assert is_heic(_heic())
    assert not is_heic(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 32)
    assert not is_heic(b"\xff\xd8\xff\xe0")


def test_becomes_an_upright_jpeg_without_metadata():
    img = Image.open(io.BytesIO(heic_to_jpeg(_turned_with_gps())))
    assert img.format == "JPEG"
    assert img.size == (32, 64)
    assert not img.getexif() and "exif" not in img.info


def test_a_big_photo_is_made_the_size_of_the_others():
    assert Image.open(io.BytesIO(heic_to_jpeg(_heic((4000, 2000))))).size == (2560, 1280)


def test_a_broken_heic_is_refused():
    with pytest.raises(HTTPException) as err:
        heic_to_jpeg(b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64)
    assert err.value.status_code == 415


def test_the_story_stores_the_jpeg(monkeypatch):
    uploads = {}

    class Db:
        def table(self, name):
            self.name = name
            return self

        def select(self, *_):
            return self

        def eq(self, *_):
            return self

        def insert(self, row):
            self.row = row
            return self

        def execute(self):
            data = [{"event_id": "e"}] if self.name == "event_days" else [{**self.row, "id": "p1"}]
            return type("Result", (), {"data": data})()

    monkeypatch.setattr(stories, "supabase", Db())
    monkeypatch.setattr(stories.minio_client, "upload_bytes", lambda key, content, ctype: uploads.update({key: (content, ctype)}) or f"https://cdn.test/{key}")
    row = stories._store_story_photo("d", "Sam", _heic())

    assert row["image_url"].endswith(".jpg")
    content, ctype = uploads[row["image_url"].removeprefix("https://cdn.test/")]
    assert ctype == "image/jpeg" and content.startswith(b"\xff\xd8")
