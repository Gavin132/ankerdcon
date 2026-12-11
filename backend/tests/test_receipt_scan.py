"""Reading a receipt photo: putting the pieces of text back into rows, and the endpoint around it."""
import io

from PIL import Image

from app.services import receipt_scan
from app.services.receipt_scan import rows_of
from tests.test_settlements_flow import env  # noqa: F401  (env is a fixture)


def box(x, y, w=200, h=30, slope=0.0):
    """A box whose right side is `slope` lower than its left, like text on a photo held crooked."""
    return [[x, y], [x + w, y + slope * w], [x + w, y + slope * w + h], [x, y + h]]


def test_name_and_price_end_up_on_one_row_in_reading_order():
    boxes = [box(500, 100, 100), box(40, 102), box(40, 160), box(500, 158, 100)]
    texts = ["12,50", "Pizza", "Cola", "3,00"]
    assert rows_of(boxes, texts) == ["Pizza   12,50", "Cola   3,00"]


def test_a_tilted_photo_does_not_pair_a_price_with_the_row_below():
    # Tilted by about 8 degrees: the price sits 55 px lower than its name, closer to the next row's name.
    slope = 0.14
    boxes = [box(40, 100, 200, slope=slope), box(560, 100 + 520 * slope, 100, slope=slope),
             box(40, 160, 200, slope=slope), box(560, 160 + 520 * slope, 100, slope=slope)]
    texts = ["Pizza", "12,50", "Cola", "3,00"]
    assert rows_of(boxes, texts) == ["Pizza   12,50", "Cola   3,00"]


def test_nothing_in_nothing_out():
    assert rows_of([], []) == []
    assert rows_of([box(0, 0)], ["  "]) == []


def _photo() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(out, "JPEG")
    return out.getvalue()


def test_the_endpoint_returns_the_text(env, monkeypatch):  # noqa: F811
    _, client, _, _ = env
    monkeypatch.setattr(receipt_scan, "read_receipt", lambda photo: "Cola   3,00")
    resp = client.post("/api/expenses/receipt/scan", files={"file": ("bon.jpg", _photo(), "image/jpeg")})
    assert resp.status_code == 200
    assert resp.json() == {"text": "Cola   3,00"}


def test_a_failing_reader_says_to_type_it_instead(env, monkeypatch):  # noqa: F811
    _, client, _, _ = env

    def broken(photo):
        raise RuntimeError("model missing")

    monkeypatch.setattr(receipt_scan, "read_receipt", broken)
    resp = client.post("/api/expenses/receipt/scan", files={"file": ("bon.jpg", _photo(), "image/jpeg")})
    assert resp.status_code == 503
    assert "zelf" in resp.json()["detail"]
