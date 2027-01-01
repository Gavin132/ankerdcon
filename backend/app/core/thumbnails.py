"""Smaller copies of a story photo, so grids and the story viewer do not pull the full-size file.

A photo as the app stores it is up to 2560 px wide, easily a megabyte. A grid of nine of those is
ten megabytes of mobile data for pictures shown 100 px wide. So each photo gets two lighter WebP
copies next to the original:

  * a *thumbnail* (480 px on the long side) for grids, the story ring and profile photos;
  * a *preview* (1280 px) for the story viewer, which is plenty for a phone screen. Only made when the
    original is clearly bigger than that; a smaller original is its own preview.

The original is never touched: downloads, the zip and "share" all keep using it.
"""
from __future__ import annotations

from io import BytesIO

from PIL import Image, ImageOps

THUMB_MAX = 480
PREVIEW_MAX = 1280
# An original only a little over the preview size is not worth a second copy.
PREVIEW_ONLY_ABOVE = 1500

_THUMB_QUALITY = 74
_PREVIEW_QUALITY = 80

THUMB_SUFFIX = ".thumb.webp"
PREVIEW_SUFFIX = ".preview.webp"
POSTER_SUFFIX = ".poster.jpg"
# Every file made from a story photo, for telling them apart from the photos themselves.
# The clip of a motion photo. Its still ends in LIVE_STILL_SUFFIX, which is how the app knows there is one: the two
# share a name, so no column is needed.
MOTION_SUFFIX = ".motion.mp4"
LIVE_STILL_SUFFIX = "-live.jpg"
DERIVATIVE_SUFFIXES = (THUMB_SUFFIX, PREVIEW_SUFFIX, POSTER_SUFFIX, MOTION_SUFFIX)


# The name of an H.264 copy that replaced an HEVC story video (app/core/transcode.py): the same base as the
# original, so the lighter copies still belong to it.
CONVERTED_SUFFIX = ".h264.mp4"


def is_derivative(key: str) -> bool:
    return key.endswith(DERIVATIVE_SUFFIXES)


def derivative_keys_by_name(key: str) -> list[str]:
    """The keys the lighter copies of the story file `key` would have, from its name alone (`<base>.thumb.webp`,
    ...). For cleaning up when the database row that names them is already gone; deleting a key that does not
    exist is harmless."""
    if is_derivative(key) or "." not in key.rsplit("/", 1)[-1]:
        return []
    base = key[: -len(CONVERTED_SUFFIX)] if key.endswith(CONVERTED_SUFFIX) else key.rsplit(".", 1)[0]
    return [f"{base}{suffix}" for suffix in DERIVATIVE_SUFFIXES]


_DERIVATIVE_COLUMNS = ("poster_url", "thumb_url", "preview_url")


def derivative_urls(row: dict) -> list[str]:
    """The files made from a story photo (its video poster, thumbnail and preview), for cleaning up with it."""
    motion = motion_url_of(row.get("image_url") or "")
    return [row[c] for c in _DERIVATIVE_COLUMNS if row.get(c)] + ([motion] if motion else [])


def motion_url_of(image_url: str) -> str | None:
    """Where the clip of a motion photo is; None for an ordinary photo."""
    if not image_url.endswith(LIVE_STILL_SUFFIX):
        return None
    return image_url[: -len(".jpg")] + MOTION_SUFFIX


def _encode(img: Image.Image, longest: int, quality: int) -> bytes:
    img = img.copy()
    img.thumbnail((longest, longest), Image.LANCZOS)
    out = BytesIO()
    img.save(out, "WEBP", quality=quality, method=4)
    return out.getvalue()


def make_derivatives(content: bytes, *, preview: bool = True) -> tuple[bytes, bytes | None]:
    """(thumbnail, preview or None) for an image already checked by `clean_image`. Raises on bytes
    Pillow cannot read, which cannot happen for a photo the upload route accepted."""
    img = Image.open(BytesIO(content))
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA", "P"):
        # Transparency has no place in a photo thumbnail: put it on white rather than black.
        rgba = img.convert("RGBA")
        flat = Image.new("RGB", rgba.size, "white")
        flat.paste(rgba, mask=rgba.getchannel("A"))
        img = flat
    elif img.mode != "RGB":
        img = img.convert("RGB")
    thumb = _encode(img, THUMB_MAX, _THUMB_QUALITY)
    big = preview and max(img.size) > PREVIEW_ONLY_ABOVE
    return thumb, _encode(img, PREVIEW_MAX, _PREVIEW_QUALITY) if big else None
