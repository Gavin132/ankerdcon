"""An HEVC story video is swapped for an H.264 copy after the upload, so it plays on computers without HEVC."""
import subprocess

import imageio_ffmpeg
import pytest

from app.core import transcode
from app.core.thumbnails import derivative_keys_by_name
from app.routers import stories


def _video(tmp_path, codec: str, *extra: str) -> bytes:
    """A short real video, made by the same ffmpeg that converts: 64x32, stored turned a quarter."""
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    flat, turned = tmp_path / f"{codec}.mp4", tmp_path / f"{codec}-turned.mp4"
    subprocess.run(
        [ffmpeg, "-y", "-f", "lavfi", "-i", "testsrc=size=64x32:rate=10:duration=1", "-f", "lavfi", "-i",
         "sine=duration=1", "-c:v", codec, *extra, "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(flat)],
        check=True, capture_output=True,
    )
    subprocess.run(
        [ffmpeg, "-y", "-display_rotation", "90", "-i", str(flat), "-c", "copy", str(turned)],
        check=True, capture_output=True,
    )
    return turned.read_bytes()


def _described(tmp_path, content: bytes) -> str:
    path = tmp_path / "described.mp4"
    path.write_bytes(content)
    return subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-i", str(path)], capture_output=True).stderr.decode()


def test_only_hevc_is_recognised_as_hevc(tmp_path):
    assert transcode.is_hevc(_video(tmp_path, "libx265", "-tag:v", "hvc1"))
    assert not transcode.is_hevc(_video(tmp_path, "libx264"))
    assert not transcode.is_hevc(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64)
    assert not transcode.is_hevc(b"")


@pytest.mark.parametrize("colour", [[], ["-x265-params", "colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"]])
def test_converted_to_upright_h264_with_sound(tmp_path, colour):
    converted = transcode.to_h264(_video(tmp_path, "libx265", "-tag:v", "hvc1", *colour))

    described = _described(tmp_path, converted)
    assert not transcode.is_hevc(converted)
    assert "Video: h264" in described and "Audio: aac" in described
    # The quarter turn is in the picture itself now.
    assert "32x64" in described


def test_a_file_that_cannot_be_converted_raises():
    with pytest.raises(RuntimeError):
        transcode.to_h264(b"not a video")


class _Rows:
    """The one query the conversion makes: update the row, which may be gone."""

    def __init__(self, exists: bool):
        self.exists, self.changes = exists, []

    def table(self, _):
        return self

    def update(self, change):
        self.changes.append(change)
        return self

    def eq(self, *_):
        return self

    def execute(self):
        return type("Result", (), {"data": [{}] if self.exists else []})()


@pytest.fixture
def bucket(monkeypatch):
    objects = {"e/d/abc.mov": b"hevc"}
    monkeypatch.setattr(stories.minio_client, "get_object_bytes", lambda key: (objects[key], "video/quicktime"))
    monkeypatch.setattr(stories.minio_client, "upload_bytes", lambda key, content, _: objects.update({key: content}) or f"https://cdn.test/{key}")
    monkeypatch.setattr(stories.minio_client, "delete_object", lambda key: objects.pop(key, None))
    monkeypatch.setattr(stories.transcode, "to_h264", lambda _: b"h264")
    return objects


def test_the_copy_replaces_the_original(bucket, monkeypatch):
    rows = _Rows(exists=True)
    monkeypatch.setattr(stories, "supabase", rows)
    stories._convert_to_h264("p1", "e/d/abc.mov")
    assert bucket == {"e/d/abc.h264.mp4": b"h264"}
    assert rows.changes == [{"image_url": "https://cdn.test/e/d/abc.h264.mp4"}]


def test_a_video_deleted_meanwhile_leaves_nothing_behind(bucket, monkeypatch):
    monkeypatch.setattr(stories, "supabase", _Rows(exists=False))
    stories._convert_to_h264("p1", "e/d/abc.mov")
    assert "e/d/abc.h264.mp4" not in bucket


def test_a_failed_conversion_keeps_the_original(bucket, monkeypatch):
    def fail(_):
        raise RuntimeError("no")

    monkeypatch.setattr(stories.transcode, "to_h264", fail)
    monkeypatch.setattr(stories, "supabase", _Rows(exists=True))
    stories._convert_to_h264("p1", "e/d/abc.mov")
    assert bucket == {"e/d/abc.mov": b"hevc"}


def test_the_lighter_copies_are_found_from_a_converted_name():
    assert "e/d/abc.poster.jpg" in derivative_keys_by_name("e/d/abc.h264.mp4")
