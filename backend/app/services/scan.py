"""Scan orchestration: upload -> CV -> OCR -> layout -> sync plan -> apply with history."""

from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

import cv2
import numpy as np

from app.config import Settings
from app.models import Block, Lecture, PendingBlock, Scan, SyncEvent
from app.services.cv import MAX_SIDE, _downscale, block_fingerprint, clean_background, extract_blocks, extract_regions, rotate_image, straighten_board
from app.services.ocr import DeepSeekOCR, get_ocr
from app.services.sync import DeepSeekSync
from app.services.lecture_generation import recognize_board
from app.services.facsimile import board_safe_crop, clean_facsimile, page_blocks, remove_repeated_regions

PAGE_W = 794  # A4 @ 96dpi
PAGE_H = 1123
MARGIN_X = 56
MARGIN_TOP = 64
MARGIN_BOTTOM = 72
SCALE = 0.62  # fit straightened scan width onto a notebook page
MIN_BLOCK_SIDE = 8


def _storage(settings: Settings) -> Path:
    p = Path(settings.storage_dir)
    (p / "uploads").mkdir(parents=True, exist_ok=True)
    (p / "blocks").mkdir(parents=True, exist_ok=True)
    (p / "processed").mkdir(parents=True, exist_ok=True)
    (p / "pending").mkdir(parents=True, exist_ok=True)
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


def analyse_scan(
    settings: Settings,
    image_bgr: np.ndarray,
    quad: np.ndarray | None = None,
    rotation: int = 0,
) -> tuple[list[dict], np.ndarray, np.ndarray]:
    """Run CV + OCR over a board photo.

    Returns (blocks, straightened_board, cleaned_board). Each block has
    `png` bytes, pixel bbox and a rough `type`.
    """
    image_bgr = rotate_image(image_bgr, rotation)
    straight = _downscale(straighten_board(image_bgr, quad), MAX_SIDE)
    if settings.tokenwave_api_key:
        ok, jpeg = cv2.imencode('.jpg', straight, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not ok:
            raise RuntimeError('Не удалось подготовить фотографию')
        recognition = recognize_board(settings, jpeg.tobytes())
        cropped = board_safe_crop(straight, recognition.get('bbox'))
        clean = clean_facsimile(cropped)
        blocks = page_blocks(clean, str(recognition.get('text') or ''))
        return blocks, straight, clean
    # cleaned board for the preview screen
    clean, mask = clean_background(straight)
    ocr = get_ocr(settings)
    if isinstance(ocr, DeepSeekOCR) and settings.deepseek_api_key:
        ok, jpeg = cv2.imencode(".jpg", straight, [cv2.IMWRITE_JPEG_QUALITY, 90])
        regions = ocr.describe_board(jpeg.tobytes()) if ok else []
        hints = extract_blocks(straight, already_straightened=True)
        blocks = extract_regions(straight, mask, regions, hints)
        if blocks:
            return blocks, straight, clean
        # If the vision API is unavailable, preserve the original CV result.
        blocks = hints
        for b in blocks:
            b["ocr_text"] = b["semantic"] = ""
        return blocks, straight, clean
    blocks = extract_blocks(straight, already_straightened=True)
    descriptions = ocr.describe_many([b["png"] for b in blocks])
    for b, description in zip(blocks, descriptions):
        b["ocr_text"] = description
        b["semantic"] = b["ocr_text"]
    return blocks, straight, clean


def _to_page(b: dict, z: int, origin: tuple[float, float] = (0.0, 0.0)) -> dict:
    return {
        "x": b["x"] * SCALE,
        "y": b["y"] * SCALE,
        "w": b["w"] * SCALE,
        "h": b["h"] * SCALE,
        "ocr_text": b.get("ocr_text", ""),
        "semantic": b.get("semantic", ""),
        "block_type": b.get("type") or b.get("block_type") or "handwriting",
        "z_index": z,
        "new_index": z,
        "_png": b.get("png"),
    }


def _snap(v: float, origin: float = MARGIN_TOP) -> float:
    """Snap a coordinate to the placement grid used by `find_free_spot`."""
    step = 18.0
    return origin + round((v - origin) / step) * step


def _scan_origin(db, lecture: Lecture) -> tuple[float, float]:
    """Where board content anchors on the notebook page.

    The first scan's blocks are placed by `find_free_spot`, which snaps the
    first block to the grid at (MARGIN_X, MARGIN_TOP) and then each following
    block keeps its relative board position (scaled to the page). So the
    anchor is always (MARGIN_X, MARGIN_TOP), and the remaining blocks of that
    first scan are offset by their own board coordinates.
    """
    return float(MARGIN_X), float(MARGIN_TOP)


def _existing_for_sync(db, lecture: Lecture) -> list[dict]:
    return [
        {
            "id": b.id,
            "page": b.page,
            "x": b.x,
            "y": b.y,
            "w": b.w,
            "h": b.h,
            "ocr_text": b.ocr_text,
            "semantic": b.semantic,
            "block_type": b.block_type,
            "fingerprint": (b.meta or {}).get("fingerprint", ""),
        }
        for b in db.query(Block).filter_by(lecture_id=lecture.id).filter(Block.block_type != 'annotation').order_by(Block.z_index).all()
    ]


def plan_for_lecture(
    db,
    settings: Settings,
    lecture: Lecture,
    new_blocks: list[dict],
) -> list[dict]:
    """Compare the new scan with the lecture.

    A stored block's x/y is the *placed* position (snapped by find_free_spot),
    a new block's x/y is its *board* position scaled to the page. Both are
    brought to the same canvas below: anchor the scan top-left to the page
    origin and snap to the placement grid, so a re-scan of the same board
    overlaps its stored copy and is matched instead of duplicated.
    """
    existing = _existing_for_sync(db, lecture)
    norm_new = []
    for i, raw in enumerate(new_blocks):
        n = _to_page(raw, i)
        fp = block_fingerprint(raw["png"]) if raw.get("png") else ""
        norm_new.append({**n, "fingerprint": fp})

    origin = _scan_origin(db, lecture)
    # A stored block's x/y is the *placed* position (snapped by find_free_spot),
    # while a new block's x/y is its *board* position scaled to the page. Put
    # both on the same canvas: anchor the top-left of the scan to the page
    # origin and snap to the placement grid the way apply will.
    if norm_new:
        board_anchor_x = min(b["x"] for b in norm_new)
        board_anchor_y = min(b["y"] for b in norm_new)
        dx = origin[0] - board_anchor_x
        dy = origin[1] - board_anchor_y
        for n in norm_new:
            n["x"] = _snap(n["x"] + dx, MARGIN_X)
            n["y"] = _snap(n["y"] + dy, MARGIN_TOP)

    if norm_new and all(n.get('block_type') == 'facsimile' for n in norm_new):
        # Preserve every snapshot in sequence. Only an identical visual page is a duplicate.
        by_fingerprint = {b['fingerprint']: b for b in existing if b.get('fingerprint')}
        plan = []
        for i, block in enumerate(norm_new):
            same = by_fingerprint.get(block.get('fingerprint'))
            if same:
                plan.append({'action': 'keep', 'block_id': same['id'], 'new_index': i, 'confidence': 1.0})
            else:
                plan.append({'action': 'add', 'new': block, 'new_index': i, 'confidence': 1.0})
        return plan

    sync = DeepSeekSync(settings)
    return sync.plan(existing, norm_new)


# --------------------------------------------------------------------------- layout


def _clamp_y(y: float, h: float, page: int, page_count: int) -> float:
    return float(max(0.0, min(y, PAGE_H - h - 8)))


def _overlaps(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> bool:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix = max(0.0, min(ax2, bx2) - max(ax1, bx1))
    iy = max(0.0, min(ay2, by2) - max(ay1, by1))
    inter = ix * iy
    if inter <= 0:
        return False
    smaller = min((ax2 - ax1) * (ay2 - ay1), (bx2 - bx1) * (by2 - by1))
    return inter / max(1.0, smaller) > 0.12


def find_free_spot(
    x: float, y: float, w: float, h: float, page: int, page_count: int, occupied: list[tuple]
) -> tuple[float, float, int]:
    """Find a spot on the page(s) where the block does not cover existing
    material. Returns (x, y, page). Auto-creates new pages when full."""
    x = float(max(MARGIN_X, min(x, PAGE_W - w - MARGIN_X)))
    y = float(max(MARGIN_TOP, min(y, PAGE_H - h - MARGIN_BOTTOM)))
    for _ in range(page_count - page + 2):
        cand = _best_position_on_page(x, y, w, h, page, occupied)
        if cand is not None:
            return cand[0], cand[1], page
        page += 1
        x, y = float(MARGIN_X), float(MARGIN_TOP)
    return x, y, page


def _best_position_on_page(
    x: float, y: float, w: float, h: float, page: int, occupied: list[tuple]
) -> tuple[float, float] | None:
    page_boxes = [b for b in occupied if b[0] == page]
    step = 18.0
    best = None
    best_dist = 1e18
    max_x = PAGE_W - w - MARGIN_X
    max_y = PAGE_H - h - MARGIN_BOTTOM
    for yy in np.arange(MARGIN_TOP, max(MARGIN_TOP, max_y) + 1, step):
        for xx in (x, *np.arange(MARGIN_X, max(MARGIN_X, max_x) + 1, step)):
            xx = float(min(xx, max_x))
            box = (xx, float(yy), xx + w, float(yy) + h)
            if any(_overlaps(box, (b[1], b[2], b[1] + b[3], b[2] + b[4])) for b in page_boxes):
                continue
            dist = abs(xx - x) + abs(float(yy) - y)
            if dist < best_dist:
                best, best_dist = (xx, float(yy)), dist
        if best is not None and best_dist < step * 2:
            break
    return best


def occupied_boxes(db, lecture_id: str, exclude: set[str] | None = None) -> list[tuple]:
    exclude = exclude or set()
    rows = db.query(Block).filter_by(lecture_id=lecture_id).filter(Block.block_type != 'annotation').all()
    return [(b.page, b.x, b.y, b.w, b.h) for b in rows if b.id not in exclude]


# --------------------------------------------------------------------------- apply


def _write_block_png(settings: Settings, png: bytes) -> str:
    root = _storage(settings)
    rel = f"blocks/{uuid.uuid4().hex}.png"
    (root / rel).write_bytes(png)
    return rel


def _resolve_staged(db, settings: Settings, scan: Scan | None, new: dict) -> bytes | None:
    """Get PNG bytes for a planned block: staged pending block (mobile apply
    only sends ids) or inline base64/png bytes."""
    if new.get("_png"):
        return new["_png"]
    if new.get("png_b64"):
        import base64

        try:
            return base64.b64decode(new["png_b64"])
        except Exception:
            return None
    pending_id = new.get("pending_id")
    if pending_id:
        pb = db.get(PendingBlock, pending_id)
        if pb and pb.png_path:
            p = _storage(settings) / pb.png_path
            if p.exists():
                return p.read_bytes()
    # the API sends `pending_token` = "<scan_id>/<index>"
    token = new.get("pending_token")
    if token and "/" in str(token):
        sid, idx = str(token).split("/")[-2:]
        p = _storage(settings) / "pending" / sid / f"{idx}.png"
        if p.exists():
            return p.read_bytes()
    return None


def _next_version(db, lecture: Lecture) -> int:
    last = (
        db.query(SyncEvent)
        .filter_by(lecture_id=lecture.id)
        .order_by(SyncEvent.version.desc())
        .first()
    )
    return (last.version if last else 0) + 1


def deduplicate_saved_pages(db, settings: Settings, lecture: Lecture) -> int:
    """Clean repeats in already saved scans, keeping the previous version for undo."""
    references = []
    version = _next_version(db, lecture)
    changed = 0
    blocks = db.query(Block).filter_by(lecture_id=lecture.id, block_type='facsimile').order_by(Block.z_index).all()
    for block in blocks:
        path = _storage(settings) / block.png_path
        if not path.is_file():
            continue
        image = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            continue
        if any(image.shape == reference.shape and np.array_equal(image, reference) for reference in references):
            remaining, removed = None, 1
        else:
            remaining, removed = remove_repeated_regions(image, references)
        if not removed:
            references.append(image)
            continue
        old = {field: getattr(block, field) for field in ('id', 'lecture_id', 'scan_id', 'page', 'x', 'y', 'w', 'h', 'z_index', 'png_path', 'ocr_text', 'semantic', 'block_type', 'meta')}
        payload = {'old': old, 'old_page_count': lecture.page_count}
        if remaining is None:
            db.add(SyncEvent(lecture_id=lecture.id, block_id=block.id, action='dedupe_delete', payload=payload, version=version))
            db.delete(block)
        else:
            ok, png = cv2.imencode('.png', remaining)
            if not ok:
                continue
            data = png.tobytes()
            ratio = remaining.shape[1] / remaining.shape[0]
            block.w = min(block.w, (PAGE_H - MARGIN_BOTTOM - block.y) * ratio)
            block.h = block.w / ratio
            block.png_path = _write_block_png(settings, data)
            block.meta = {**(block.meta or {}), 'fingerprint': block_fingerprint(data)}
            db.add(SyncEvent(lecture_id=lecture.id, block_id=block.id, action='replace', payload=payload, version=version))
            references.append(remaining)
        changed += 1
    if changed:
        db.flush()
        last_page = db.query(Block.page).filter_by(lecture_id=lecture.id).order_by(Block.page.desc()).first()
        lecture.page_count = max(1, last_page[0] + 1 if last_page else 1)
        db.commit()
    return changed


def apply_plan(
    db, settings: Settings, lecture: Lecture, scan: Scan | None, plan: list[dict]
) -> list[SyncEvent]:
    """Apply a sync plan, writing PNG blocks and history events.

    Returns (events, created_blocks). `version` groups all events of one apply
    so a single undo reverts the whole scan.
    """
    events: list[SyncEvent] = []
    created: list[Block] = []
    if not plan:
        return events

    version = _next_version(db, lecture)
    page_count = max(1, lecture.page_count)
    z_top = (
        db.query(Block).filter_by(lecture_id=lecture.id).order_by(Block.z_index.desc()).first()
    )
    z_next = (z_top.z_index + 1) if z_top else 1

    # pending blocks that are referenced by the plan
    pending_refs: list[PendingBlock] = []
    for item in plan:
        pid = (item.get("new") or {}).get("pending_id")
        if pid:
            pb = db.get(PendingBlock, pid)
            if pb is not None:
                pending_refs.append(pb)

    def mark_used(item: dict):
        pid = (item.get("new") or {}).get("pending_id")
        if pid:
            pb = db.get(PendingBlock, pid)
            if pb is not None:
                pb.used = True
        token = (item.get("new") or {}).get("pending_token")
        if token and "/" in str(token):
            sid, idx = str(token).split("/")[-2:]
            pb = (
                db.query(PendingBlock)
                .filter_by(scan_id=sid, idx=int(idx))
                .first()
            )
            if pb is not None:
                pb.used = True

    for item in plan:
        action = item.get("action")
        if action == "keep":
            if item.get("block_id"):
                events.append(
                    SyncEvent(
                        lecture_id=lecture.id,
                        scan_id=scan.id if scan else None,
                        action="keep",
                        block_id=item["block_id"],
                        version=version,
                    )
                )
                mark_used(item)
            continue
        new = item.get("new") or {}
        png = _resolve_staged(db, settings, scan, new)
        if png is None:
            continue
        png_path = _write_block_png(settings, png)
        w = float(new.get("w", 0)) or 1.0
        h = float(new.get("h", 0)) or 1.0
        x = float(new.get("x", MARGIN_X))
        y = float(new.get("y", MARGIN_TOP))
        block_type = new.get("block_type") or new.get("type") or "handwriting"

        if action == "attach" and item.get("block_id"):
            parent = db.get(Block, item["block_id"])
            if parent is None:
                continue
            target_page = parent.page
            tx = parent.x + parent.w + 10 if parent.w < PAGE_W * 0.6 else parent.x
            ty = parent.y + parent.h + 6 if tx == parent.x else parent.y + max(0.0, (parent.h - h) / 2)
            placed_x, placed_y, placed_page = find_free_spot(
                tx, ty, w, h, target_page, page_count, occupied_boxes(db, lecture.id)
            )
            block = Block(
                lecture_id=lecture.id,
                scan_id=scan.id if scan else None,
                page=placed_page,
                x=placed_x,
                y=placed_y,
                w=w,
                h=h,
                z_index=z_next,
                png_path=png_path,
                ocr_text=new.get("ocr_text", ""),
                semantic=new.get("semantic", "") or new.get("ocr_text", ""),
                block_type=block_type,
                meta={
                    "attached_to": parent.id,
                    "batch": version,
                    "fingerprint": block_fingerprint(png),
                },
            )
            z_next += 1
            db.add(block)
            db.flush()
            events.append(
                SyncEvent(
                    lecture_id=lecture.id,
                    scan_id=scan.id if scan else None,
                    action="attach",
                    block_id=block.id,
                    payload={
                        "x": placed_x,
                        "y": placed_y,
                        "page": placed_page,
                        "w": w,
                        "h": h,
                        "png_path": png_path,
                        "parent": parent.id,
                    },
                    version=version,
                )
            )
            created.append(block)
            page_count = max(page_count, placed_page + 1)
            mark_used(item)
            continue

        if action in {"update", "replace"} and item.get("block_id"):
            block = db.get(Block, item["block_id"])
            if block is None:
                continue
            old = {
                "x": block.x,
                "y": block.y,
                "w": block.w,
                "h": block.h,
                "page": block.page,
                "png_path": block.png_path,
                "ocr_text": block.ocr_text,
                "semantic": block.semantic,
                "block_type": block.block_type,
            }
            # keep the old footprint centre, fit new size, avoid covering neighbours
            cx = block.x + block.w / 2
            cy = block.y + block.h / 2
            nx = cx - w / 2
            ny = cy - h / 2
            placed_x, placed_y, placed_page = find_free_spot(
                nx,
                ny,
                w,
                h,
                block.page,
                page_count,
                occupied_boxes(db, lecture.id, exclude={block.id}),
            )
            if placed_page == block.page and abs(placed_x - nx) < 1 and abs(placed_y - ny) < 1:
                placed_x, placed_y = max(0.0, nx), _clamp_y(ny, h, block.page, page_count)
            block.png_path = png_path
            block.x, block.y, block.w, block.h = placed_x, placed_y, w, h
            block.ocr_text = new.get("ocr_text", "")
            block.semantic = new.get("semantic", "") or new.get("ocr_text", "")
            block.block_type = block_type
            block.scan_id = scan.id if scan else None
            block.meta = {**(block.meta or {}), "batch": version}
            page_count = max(page_count, placed_page + 1)
            block.page = placed_page
            events.append(
                SyncEvent(
                    lecture_id=lecture.id,
                    scan_id=scan.id if scan else None,
                    action=action,
                    block_id=block.id,
                    payload={
                        "old": old,
                        "new": {
                            "x": placed_x,
                            "y": placed_y,
                            "page": placed_page,
                            "w": w,
                            "h": h,
                            "png_path": png_path,
                        },
                    },
                    version=version,
                )
            )
            mark_used(item)
            continue

        # add (default)
        # x/y from the sync plan are in notebook coordinates (same canvas the
        # first scan was placed on). Place directly there; find_free_spot only
        # nudges when the spot is occupied or out of bounds.
        occupied = occupied_boxes(db, lecture.id)
        if block_type == 'facsimile':
            placed_page = max((box[0] for box in occupied), default=0)
            bottom = max((box[2] + box[4] for box in occupied if box[0] == placed_page), default=MARGIN_TOP - 18)
            placed_y = max(MARGIN_TOP, bottom + 18)
            if placed_y + h > PAGE_H - MARGIN_BOTTOM:
                placed_page += 1
                placed_y = MARGIN_TOP
            placed_x = (PAGE_W - w) / 2
        else:
            placed_x, placed_y, placed_page = find_free_spot(x, y, w, h, 0, page_count, occupied)
        block = Block(
            lecture_id=lecture.id,
            scan_id=scan.id if scan else None,
            page=placed_page,
            x=placed_x,
            y=placed_y,
            w=w,
            h=h,
            z_index=z_next,
            png_path=png_path,
            ocr_text=new.get("ocr_text", ""),
            semantic=new.get("semantic", "") or new.get("ocr_text", ""),
            block_type=block_type,
            meta={"batch": version, "fingerprint": block_fingerprint(png)},
        )
        z_next += 1
        db.add(block)
        db.flush()
        events.append(
            SyncEvent(
                lecture_id=lecture.id,
                scan_id=scan.id if scan else None,
                action="add",
                block_id=block.id,
                payload={
                    "x": placed_x,
                    "y": placed_y,
                    "page": placed_page,
                    "w": w,
                    "h": h,
                    "png_path": png_path,
                },
                version=version,
            )
        )
        created.append(block)
        page_count = max(page_count, placed_page + 1)
        mark_used(item)

    for e in events:
        db.add(e)

    lecture.page_count = page_count
    db.flush()
    db.commit()
    return events


def undo_last_version(db, settings: Settings, lecture: Lecture) -> int:
    """Revert the latest applied sync version (all events of one scan).
    Returns number of events reverted."""
    events = (
        db.query(SyncEvent)
        .filter_by(lecture_id=lecture.id)
        .filter(SyncEvent.action.in_(["add", "update", "replace", "attach", "dedupe_delete"]))
        .order_by(SyncEvent.version.desc())
        .all()
    )
    if not events:
        return 0
    latest = events[0].version
    to_revert = [e for e in events if e.version == latest]
    restore_page_count = 0
    for e in reversed(to_revert):
        restore_page_count = max(restore_page_count, (e.payload or {}).get('old_page_count', 0))
        if e.action in {"add", "attach"} and e.block_id:
            b = db.get(Block, e.block_id)
            if b is not None:
                db.delete(b)
        elif e.action in {"update", "replace"} and e.block_id:
            b = db.get(Block, e.block_id)
            old = (e.payload or {}).get("old") or {}
            if b is not None and old:
                b.png_path = old.get("png_path", b.png_path)
                b.x = old.get("x", b.x)
                b.y = old.get("y", b.y)
                b.w = old.get("w", b.w)
                b.h = old.get("h", b.h)
                b.page = old.get("page", b.page)
                b.ocr_text = old.get("ocr_text", b.ocr_text)
                b.semantic = old.get("semantic", b.semantic)
                b.block_type = old.get("block_type", b.block_type)
                b.meta = old.get('meta', b.meta)
        elif e.action == 'dedupe_delete' and (e.payload or {}).get('old'):
            if db.get(Block, e.block_id) is None:
                db.add(Block(**e.payload['old']))
        db.delete(e)
    # shrink page count if the last pages became empty
    db.flush()
    max_page = (
        db.query(Block)
        .filter_by(lecture_id=lecture.id)
        .order_by(Block.page.desc())
        .first()
    )
    lecture.page_count = max(1, restore_page_count, (max_page.page + 1) if max_page else 1)
    db.commit()
    return len(to_revert)


def purge_pending(db, settings: Settings, scan: Scan) -> None:
    root = _storage(settings)
    rows = db.query(PendingBlock).filter_by(scan_id=scan.id).all()
    for r in rows:
        if r.png_path:
            p = root / r.png_path
            if p.exists():
                try:
                    p.unlink()
                except OSError:
                    pass
        db.delete(r)
    db.flush()
