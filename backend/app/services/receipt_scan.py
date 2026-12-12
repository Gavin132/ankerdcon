"""Reads the text off a photo of a receipt, on this server (RapidOCR: PaddleOCR's models run by onnxruntime).

The photo never leaves the server. The reader finds every piece of text with a box around it; the work here is putting
the pieces back into rows ("Pizza Margherita" on the left and "12,50" on the right belong together), also when the
photo is held a little crooked, because the frontend turns each row into a line of the bill.
"""
from __future__ import annotations

import math
import threading
from io import BytesIO
from statistics import median

from app.core.logging import get_logger

logger = get_logger(__name__)

_lock = threading.Lock()
_engine = None
# Two threads: a scan takes a second or two of processor either way, and the app's other requests must not wait for it.
_THREADS = 2
_MAX_SIDE = 2000


def _load_engine():
    from rapidocr import LangRec, ModelType, OCRVersion, RapidOCR

    return RapidOCR(params={
        "Rec.lang_type": LangRec.LATIN,
        "Rec.ocr_version": OCRVersion.PPOCRV5,
        "Rec.model_type": ModelType.MOBILE,
        "Global.use_cls": False,
        "EngineConfig.onnxruntime.intra_op_num_threads": _THREADS,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
    })


def warm_up() -> None:
    """Loads (and, the first time on a machine, downloads) the models. The Dockerfile runs this while building the image."""
    global _engine
    with _lock:
        if _engine is None:
            _engine = _load_engine()


def rows_of(boxes: list[list[list[float]]], texts: list[str]) -> list[str]:
    """Text pieces put back into rows, top to bottom, each left to right. `boxes` hold four (x, y) corners each."""
    pieces = [(b, t.strip()) for b, t in zip(boxes, texts, strict=False) if t and t.strip()]
    if not pieces:
        return []

    # A photo held at an angle slopes every row: the name sits higher than its price. The boxes slope with it, so the
    # median slope of their top edges is the tilt, and turning the centres back by it makes the rows level again.
    slopes = [math.atan2(b[1][1] - b[0][1], b[1][0] - b[0][0]) for b, _ in pieces if b[1][0] != b[0][0]]
    tilt = median(slopes) if slopes else 0.0
    cos, sin = math.cos(-tilt), math.sin(-tilt)

    placed = []
    for box, text in pieces:
        cx = sum(p[0] for p in box) / 4
        cy = sum(p[1] for p in box) / 4
        height = max(math.dist(box[0], box[3]), math.dist(box[1], box[2]))
        placed.append((cx * cos - cy * sin, cx * sin + cy * cos, height, text))

    typical = median(h for *_, h, _ in placed)
    rows: list[list[tuple[float, float, float, str]]] = []
    for piece in sorted(placed, key=lambda p: p[1]):
        if rows and abs(piece[1] - median(p[1] for p in rows[-1])) < typical * 0.6:
            rows[-1].append(piece)
        else:
            rows.append([piece])

    # The gap between pieces is kept as spaces, so a name and its price stay apart.
    lines = []
    for row in rows:
        row.sort(key=lambda p: p[0])
        line = ""
        for i, (_x, _, _, text) in enumerate(row):
            line += (" " * (3 if i else 0)) + text
        lines.append(line)
    return lines


def read_receipt(photo: bytes) -> str:
    """The text of the photo, one line per row of the receipt. Raises RuntimeError when the reader is not installed."""
    import numpy as np
    from PIL import Image

    image = Image.open(BytesIO(photo)).convert("RGB")
    if max(image.size) > _MAX_SIDE:
        image.thumbnail((_MAX_SIDE, _MAX_SIDE))

    warm_up()
    # One scan at a time: the reader keeps state while it works, and two at once would only slow each other down.
    with _lock:
        result = _engine(np.array(image))
    if result.boxes is None or result.txts is None:
        return ""
    return "\n".join(rows_of([[list(map(float, p)) for p in box] for box in result.boxes], list(result.txts)))
