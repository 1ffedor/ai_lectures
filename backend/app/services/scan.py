"""Scan orchestration: upload -> CV -> OCR -> sync plan -> apply with history."""

from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

import cv2
import numpy as np

from app.config import Settings
from app.models import Block, Lecture, Scan, SyncEvent
from app.services.cv import extract_blocks
from app.services.ocr import get_ocr
from app.services.sync import DeepSeekSync

PAGE_W = 794  # A4 @ 96dpi
PAGE_H = 1123
SCALE = 0.6  # fit straightened scan onto a notebook page


def _storage(settings: Settings) -> Path:
    p = Path(settings.storage_dir)
    (p / "uploads").mkdir(parents=True, exist_ok=True)
    (p / "blocks").mkdir(parents=True, exist_ok=True)
    return p


def save_scan_image(settings: Settings, data: bytes, ext: str = ".png") -> tuple[str, str]:
    """Persist uploaded bytes, return (relative_path, sha256)."""
    root = _storage(settings)
    digest = hashlib.sha256(data).hexdigest()
    name = f"{uuid.uuid4().hex}{ext}"
    rel = f"uploads/{name}"
    (root / rel).write_bytes(data)
    return rel, digest


def decode_image(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("cannot decode image")
    return img


def analyse_scan(settings: Settings, image_bgr: np.ndarray) -> list[dict]:
    """Run CV + OCR over a board photo; return new block dicts (with png bytes)."""
    blocks = extract_blocks(image_bgr)
    ocr = get_ocr(settings)
    for b in blocks:
        b["ocr_text"] = ocr.describe(b["png"])
        b["semantic"] = b["ocr_text"]
    return blocks


def plan_for_lecture(db, settings: Settings, lecture: Lecture, new_blocks: list[dict]) -> list[dict]:
    existing = [
        {
            "id": b.id,
            "x": b.x,
            "y": b.y,
            "w": b.w,
            "h": b.h,
            "ocr_text": b.ocr_text,
            "semantic": b.semantic,
        }
        for b in db.query(Block).filter_by(lecture_id=lecture.id).all()
    ]
    # normalise new blocks into page coordinates for spatial comparison
    norm_new = [_to_page(b, i) for i, b in enumerate(new_blocks)]
    sync = DeepSeekSync(settings)
    return sync.plan(existing, norm_new)


def _to_page(b: dict, z: int) -> dict:
    return {
        "x": b["x"] * SCALE,
        "y": b["y"] * SCALE,
        "w": b["w"] * SCALE,
        "h": b["h"] * SCALE,
        "ocr_text": b.get("ocr_text", ""),
        "semantic": b.get("semantic", ""),
        "z_index": z,
        "_png": b.get("png"),
    }


def _write_block_png(settings: Settings, png: bytes) -> str:
    root = _storage(settings)
    rel = f"blocks/{uuid.uuid4().hex}.png"
    (root / rel).write_bytes(png)
    return rel


def apply_plan(
    db, settings: Settings, lecture: Lecture, scan: Scan, plan: list[dict]
) -> list[SyncEvent]:
    """Apply a sync plan, writing PNG blocks and history events."""
    events: list[SyncEvent] = []
    version = (lecture.events[-1].version if lecture.events else 0) + 1
    page_count = lecture.page_count

    for item in plan:
        action = item["action"]
        if action == "keep":
            if item.get("block_id"):
                events.append(
                    SyncEvent(
                        lecture_id=lecture.id, scan_id=scan.id, action="keep",
                        block_id=item["block_id"], version=version,
                    )
                )
            continue
        new = item.get("new") or {}
        png = new.get("_png") or new.get("png")
        if png is None:
            continue
        png_path = _write_block_png(settings, png)
        page = int(new.get("y", 0) // PAGE_H)
        payload = {"x": new["x"], "y": new["y"] % PAGE_H, "w": new["w"], "h": new["h"], "png_path": png_path}

        if action in {"update", "replace"} and item.get("block_id"):
            block = db.get(Block, item["block_id"])
            if block is None:
                continue
            old = {"x": block.x, "y": block.y, "w": block.w, "h": block.h, "png_path": block.png_path}
            block.png_path = png_path
            block.x, block.y, block.w, block.h = new["x"], new["y"] % PAGE_H, new["w"], new["h"]
            block.ocr_text = new.get("ocr_text", "")
            block.semantic = new.get("semantic", "")
            block.scan_id = scan.id
            payload["old"] = old
            event = SyncEvent(
                lecture_id=lecture.id, scan_id=scan.id, action=action,
                block_id=block.id, payload=payload, version=version,
            )
        else:  # add
            block = Block(
                lecture_id=lecture.id, scan_id=scan.id, page=page,
                x=new["x"], y=new["y"] % PAGE_H, w=new["w"], h=new["h"],
                z_index=new.get("z_index", 0), png_path=png_path,
                ocr_text=new.get("ocr_text", ""), semantic=new.get("semantic", ""),
            )
            db.add(block)
            db.flush()
            event = SyncEvent(
                lecture_id=lecture.id, scan_id=scan.id, action="add",
                block_id=block.id, payload=payload, version=version,
            )
        db.add(event)
        events.append(event)
        if page + 1 > page_count:
            page_count = page + 1

    lecture.page_count = page_count
    lecture.updated_at = lecture.updated_at  # trigger onupdate
    db.commit()
    return events


def undo_last_version(db, settings: Settings, lecture: Lecture) -> int:
    """Revert the latest sync version. Returns number of events reverted."""
    events = db.query(SyncEvent).filter_by(lecture_id=lecture.id).order_by(SyncEvent.version.desc()).all()
    if not events:
        return 0
    latest = events[0].version
    to_revert = [e for e in events if e.version == latest]
    for e in reversed(to_revert):
        if e.action == "add" and e.block_id:
            b = db.get(Block, e.block_id)
            if b:
                db.delete(b)
        elif e.action in {"update", "replace"} and e.block_id:
            b = db.get(Block, e.block_id)
            old = (e.payload or {}).get("old") or {}
            if b and old:
                b.png_path = old.get("png_path", b.png_path)
                b.x, b.y, b.w, b.h = old.get("x", b.x), old.get("y", b.y), old.get("w", b.w), old.get("h", b.h)
        db.delete(e)
    db.commit()
    return len(to_revert)
