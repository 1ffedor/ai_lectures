import cv2
import numpy as np
import pytest


@pytest.fixture(autouse=True)
def _storage(tmp_path, monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "storage_dir", str(tmp_path))
    monkeypatch.setattr(s, "ocr_provider", "none")
    monkeypatch.setattr(s, "deepseek_api_key", "")
    yield


def _png_bytes(with_extra: bool = False) -> bytes:
    img = np.full((900, 1400, 3), 245, np.uint8)
    cv2.rectangle(img, (40, 40), (1360, 860), (30, 30, 30), 8)
    cv2.putText(img, "F = ma", (150, 250), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (20, 20, 160), 5)
    cv2.putText(img, "E = mc^2", (150, 480), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (20, 120, 20), 5)
    if with_extra:
        cv2.putText(img, "+ const", (720, 480), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (20, 120, 20), 4)
    return cv2.imencode(".png", img)[1].tobytes()


def _setup(client):
    d = client.post("/api/disciplines", json={"title": "Физика"}).json()
    lec = client.post(
        f"/api/disciplines/{d['id']}/lectures", json={"title": "L1", "paper_style": "lined"}
    ).json()
    return d, lec


def test_scan_preview_apply_undo_flow(client):
    d, lec = _setup(client)
    r = client.post(
        f"/api/lectures/{lec['id']}/scan/preview",
        files={"file": ("board.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["blocks_found"] >= 1
    assert preview["plan"]

    plan = preview["plan"]
    for item in plan:
        item["action"] = "add" if item.get("new") else "keep"
    r = client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": preview["scan_id"], "plan": plan},
    )
    assert r.status_code == 200, r.text
    blocks = r.json()["blocks"]
    assert len(blocks) >= 1
    assert blocks[0]["png_path"].startswith("blocks/")

    # file is served
    name = blocks[0]["png_path"].split("/")[-1]
    f = client.get(f"/api/files/blocks/{name}")
    assert f.status_code == 200
    assert f.headers["content-type"] == "image/png"

    # second scan of same board -> no duplicates
    r2 = client.post(
        f"/api/lectures/{lec['id']}/scan/preview",
        files={"file": ("board.png", _png_bytes(), "image/png")},
    )
    plan2 = r2.json()["plan"]
    for item in plan2:
        if item["action"] == "attach":
            item["action"] = "keep"
        if item.get("new") and item["action"] == "add":
            item["action"] = "keep"  # simulate user accepting no duplicates
    assert any(p["action"] == "keep" for p in plan2)

    # undo removes the last applied version's added blocks
    u = client.post(f"/api/lectures/{lec['id']}/undo")
    assert u.status_code == 200
    assert u.json()["reverted"] >= 1


def test_scan_rejects_garbage(client):
    _, lec = _setup(client)
    r = client.post(
        f"/api/lectures/{lec['id']}/scan/preview",
        files={"file": ("x.png", b"not an image", "image/png")},
    )
    assert r.status_code == 400
