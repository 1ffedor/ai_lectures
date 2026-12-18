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


def _board(lines: list[tuple[str, tuple[int, int]]], extra: str | None = None) -> bytes:
    img = np.full((900, 1400, 3), 245, np.uint8)
    cv2.rectangle(img, (40, 40), (1360, 860), (30, 30, 30), 8)
    colors = [(20, 20, 160), (20, 120, 20), (160, 20, 20), (10, 10, 10)]
    for i, (text, pos) in enumerate(lines):
        cv2.putText(img, text, pos, cv2.FONT_HERSHEY_SIMPLEX, 2.0, colors[i % len(colors)], 5)
    if extra:
        cv2.putText(img, extra, (720, 480), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (20, 120, 20), 4)
    return cv2.imencode(".png", img)[1].tobytes()


def _setup(client):
    d = client.post("/api/disciplines", json={"title": "Физика"}).json()
    lec = client.post(
        f"/api/disciplines/{d['id']}/lectures", json={"title": "L1", "paper_style": "lined"}
    ).json()
    return d, lec


def _scan(client, lec_id: str, data: bytes, accept: bool = True) -> dict:
    r = client.post(
        f"/api/lectures/{lec_id}/scan/preview",
        files={"file": ("board.png", data, "image/png")},
    )
    assert r.status_code == 200, r.text
    preview = r.json()
    if accept:
        plan = preview["plan"]
        for item in plan:
            item["action"] = "keep" if item["action"] == "keep" else item["action"]
        r = client.post(
            f"/api/lectures/{lec_id}/scan/apply",
            json={"scan_id": preview["scan_id"], "plan": plan},
        )
        assert r.status_code == 200, r.text
    return preview


def test_rescan_same_board_creates_no_duplicates(client):
    _, lec = _setup(client)
    board = _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))])
    first = _scan(client, lec["id"], board)
    assert first["blocks_found"] >= 2
    blocks1 = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(blocks1) >= 2

    second = _scan(client, lec["id"], board, accept=False)
    actions = {p["action"] for p in second["plan"]}
    assert actions == {"keep"}, second["plan"]
    r = client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": second["scan_id"], "plan": second["plan"]},
    )
    blocks2 = r.json()["blocks"]
    assert len(blocks2) == len(blocks1)


def test_new_material_is_appended_and_glued_next_to_existing(client):
    _, lec = _setup(client)
    first = _board([("F = ma", (150, 250))])
    _scan(client, lec["id"], first)
    blocks1 = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(blocks1) == 1

    # teacher adds a second line on the board
    second = _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))])
    preview = _scan(client, lec["id"], second, accept=False)
    actions = [p["action"] for p in preview["plan"]]
    assert "add" in actions, preview["plan"]
    assert "keep" in actions  # old block untouched

    r = client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": preview["scan_id"], "plan": preview["plan"]},
    )
    blocks2 = r.json()["blocks"]
    assert len(blocks2) == 2
    old = next(b for b in blocks2 if b["id"] == blocks1[0]["id"])
    assert (old["x"], old["y"], old["png_path"]) == (
        blocks1[0]["x"],
        blocks1[0]["y"],
        blocks1[0]["png_path"],
    )


def test_erased_board_keeps_previous_material(client):
    _, lec = _setup(client)
    _scan(client, lec["id"], _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))]))
    before = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(before) >= 2

    # board wiped clean: only a faint frame remains -> nothing extracted
    empty = _board([])
    preview = _scan(client, lec["id"], empty, accept=False)
    assert preview["blocks_found"] == 0
    assert all(p["action"] == "keep" for p in preview["plan"])
    r = client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": preview["scan_id"], "plan": preview["plan"]},
    )
    after = r.json()["blocks"]
    assert len(after) == len(before)


def test_point_fix_replaces_single_block(client):
    _, lec = _setup(client)
    _scan(client, lec["id"], _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))]))
    before = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(before) == 2
    target = before[1]

    # teacher corrects the second line only
    fixed = _board([("F = ma", (150, 250)), ("E = mc^3", (150, 480))])
    preview = _scan(client, lec["id"], fixed, accept=False)
    upd = [p for p in preview["plan"] if p["action"] in {"update", "replace"}]
    keeps = [p for p in preview["plan"] if p["action"] == "keep"]
    assert upd, preview["plan"]
    assert any(k.get("block_id") == before[0]["id"] for k in keeps)

    r = client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": preview["scan_id"], "plan": preview["plan"]},
    )
    blocks = r.json()["blocks"]
    assert len(blocks) == 2
    untouched = next(b for b in blocks if b["id"] == before[0]["id"])
    assert untouched["png_path"] == before[0]["png_path"]
    changed = next(b for b in blocks if b["id"] == target["id"])
    assert changed["png_path"] != target["png_path"]


def test_undo_restores_previous_version(client):
    _, lec = _setup(client)
    _scan(client, lec["id"], _board([("F = ma", (150, 250))]))
    v1 = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    _scan(client, lec["id"], _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))]))
    v2 = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(v2) == len(v1) + 1

    u = client.post(f"/api/lectures/{lec['id']}/undo")
    assert u.status_code == 200
    assert u.json()["reverted"] >= 1
    v3 = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    assert len(v3) == len(v1)


def test_undo_of_point_fix_restores_old_block(client):
    _, lec = _setup(client)
    _scan(client, lec["id"], _board([("F = ma", (150, 250)), ("E = mc^2", (150, 480))]))
    before = client.get(f"/api/lectures/{lec['id']}").json()["blocks"]
    target = before[1]
    preview = _scan(
        client, lec["id"], _board([("F = ma", (150, 250)), ("E = mc^3", (150, 480))]), accept=False
    )
    client.post(
        f"/api/lectures/{lec['id']}/scan/apply",
        json={"scan_id": preview["scan_id"], "plan": preview["plan"]},
    )
    u = client.post(f"/api/lectures/{lec['id']}/undo")
    assert u.status_code == 200
    restored = next(b for b in u.json()["blocks"] if b["id"] == target["id"])
    assert restored["png_path"] == target["png_path"]
