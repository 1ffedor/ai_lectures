import cv2
import numpy as np

from app.services.cv import extract_blocks, straighten_board
from app.services.sync import geometric_plan


def _board_image(with_second_line: bool = False) -> np.ndarray:
    img = np.full((900, 1400, 3), 245, np.uint8)  # light board
    # thick dark border to hint board quad
    cv2.rectangle(img, (40, 40), (1360, 860), (30, 30, 30), 8)
    # handwriting-like lines
    cv2.putText(img, "F = ma", (150, 250), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (20, 20, 160), 5)
    cv2.putText(img, "E = mc^2", (150, 480), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (20, 120, 20), 5)
    if with_second_line:
        cv2.putText(img, "+ const", (700, 480), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (20, 120, 20), 4)
    return img


def test_straighten_keeps_size_reasonable():
    img = _board_image()
    out = straighten_board(img)
    assert out.shape[0] > 100 and out.shape[1] > 100


def test_extract_blocks_returns_transparent_png():
    img = _board_image()
    blocks = extract_blocks(img, min_area=300)
    assert len(blocks) >= 1
    b = blocks[0]
    decoded = cv2.imdecode(np.frombuffer(b["png"], np.uint8), cv2.IMREAD_UNCHANGED)
    assert decoded.shape[2] == 4  # BGRA
    assert decoded[:, :, 3].max() > 0  # has ink alpha
    assert b["w"] > 0 and b["h"] > 0


def test_extract_blocks_reading_order():
    blocks = extract_blocks(_board_image(), min_area=300)
    ys = [b["y"] for b in blocks]
    # sorted roughly top->bottom (allow grouping tolerance)
    assert ys == sorted(ys, key=lambda y: round(y / 40))


def test_geometric_plan_add_update_keep():
    existing = [
        {"id": "a", "x": 10, "y": 10, "w": 100, "h": 50, "ocr_text": "F=ma"},
        {"id": "b", "x": 10, "y": 200, "w": 100, "h": 50, "ocr_text": "старое"},
    ]
    new = [
        {"x": 10, "y": 10, "w": 100, "h": 50, "ocr_text": "F=ma"},       # same -> keep
        {"x": 10, "y": 200, "w": 100, "h": 50, "ocr_text": "старое +1"},  # changed -> update
        {"x": 400, "y": 400, "w": 100, "h": 50, "ocr_text": "новое"},     # new -> add
    ]
    plan = geometric_plan(existing, new)
    actions = sorted((p["action"], p.get("block_id")) for p in plan)
    assert ("keep", "a") in actions
    assert ("update", "b") in actions
    assert any(p["action"] == "add" for p in plan)


def test_geometric_plan_keeps_erased_material():
    existing = [{"id": "x", "x": 0, "y": 0, "w": 10, "h": 10, "ocr_text": "было"}]
    plan = geometric_plan(existing, [])
    assert plan == [{"action": "keep", "block_id": "x", "confidence": 1.0}]
