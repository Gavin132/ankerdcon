"""Turning a HEIC photo into a JPEG.

iPhones and many Android phones save photos as HEIC, which Android's and computers' browsers cannot show, or even
read to make a JPEG themselves. Such a photo is sent as it is and converted here, before anything is stored.
"""
from __future__ import annotations

from io import BytesIO

import pillow_heif
from fastapi import HTTPException, status
from PIL import Image

# The brands of the "ftyp" box that mean a HEIF still photo.
_BRANDS = {b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1"}
# The same size the app makes of every other photo before it sends it (utils/imageCompression.ts).
_MAX_SIDE = 2560
_QUALITY = 88


def is_heic(content: bytes) -> bool:
    return content[4:8] == b"ftyp" and content[8:12] in _BRANDS


def heic_to_jpeg(content: bytes) -> bytes:
    """The photo as an upright JPEG without metadata (which holds the GPS position on a phone's photos)."""
    try:
        heif = pillow_heif.open_heif(BytesIO(content), convert_hdr_to_8bit=True)
        # Asked before the pixels are decoded: a small file can claim an enormous picture.
        width, height = heif.size
        if Image.MAX_IMAGE_PIXELS and width * height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("too many pixels")
        # libheif has applied the file's own turning and mirroring by now.
        img = heif.to_pillow()
        img.thumbnail((_MAX_SIDE, _MAX_SIDE), Image.LANCZOS)
        out = BytesIO()
        # The colour profile is kept (iPhones use Display P3); nothing else of the original is.
        icc = img.info.get("icc_profile")
        img.convert("RGB").save(out, "JPEG", quality=_QUALITY, optimize=True, **({"icc_profile": icc} if icc else {}))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Deze HEIC-foto kan niet worden gelezen. Zet hem om naar JPG en probeer het opnieuw.",
        )
    return out.getvalue()
