from pathlib import Path

import cv2
import numpy as np

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.base import get_db
from app.models import Block, Lecture, PendingBlock, Scan
from app.schemas import BlockOut
from app.services.scan import (
    PAGE_H,
    PAGE_W,
    SCALE,
    _to_page,
    analyse_scan,
    apply_plan,
    decode_image,
    deduplicate_saved_pages,
    plan_for_lecture,
    purge_pending,
    save_scan_image,
    undo_last_version,
)
from app.services.facsimile import page_blocks, remove_repeated_regions
from app.services.cv import block_fingerprint

router = APIRouter()


def _lecture(db: Session, lecture_id: str) -> Lecture:
    lec = db.get(Lecture, lecture_id)
    if lec is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return lec


def _parse_quad(raw: str | None) -> list[float] | None:
    """Quad is passed as JSON '[[x,y],[x,y],[x,y],[x,y]]' in *image* pixels."""
    if not raw:
        return None
    try:
        import json

        data = json.loads(raw)
        if not isinstance(data, list) or len(data) != 4:
            return None
        out = []
        for pt in data:
            if not isinstance(pt, (list, tuple)) or len(pt) != 2:
                return None
            out.append([float(pt[0]), float(pt[1])])
        return out
    except Exception:
        return None


def _plan_public(plan: list[dict], pending_by_idx: dict[int, PendingBlock]) -> list[dict]:
    out = []
    for item in plan:
        d: dict = {
            "action": item["action"],
            "confidence": item.get("confidence", 1.0),
            "reason": item.get("reason", ""),
            "source": item.get("source", "fallback"),
            "needs_review": bool(item.get("needs_review")) or item.get("confidence", 1.0) < 0.6,
        }
        if item.get("block_id"):
            d["block_id"] = item["block_id"]
        idx = item.get("new_index")
        if item.get("new") is not None and idx is not None:
            new = item["new"]
            d["new_index"] = idx
            pb = pending_by_idx.get(idx)
            d["new"] = {
                "x": new["x"],
                "y": new["y"],
                "w": new["w"],
                "h": new["h"],
                "ocr_text": new.get("ocr_text", ""),
                "semantic": new.get("semantic", ""),
                "block_type": new.get("block_type", "handwriting"),
                "pending_id": pb.id if pb else None,
            }
        out.append(d)
    return out


@router.post("/api/lectures/{lecture_id}/scan/preview")
def scan_preview(
    lecture_id: str,
    file: UploadFile = File(...),
    quad: str | None = Form(default=None),
    rotation: int = Form(default=0),
    db: Session = Depends(get_db),
):
    """Upload board photo, run CV+OCR, return a *proposed* plan (not applied)."""
    lecture = _lecture(db, lecture_id)
    settings = get_settings()
    data = file.file.read()
    try:
        image = decode_image(data)
    except ValueError:
        raise HTTPException(status_code=400, detail="Некорректное изображение")

    quad_arr = _parse_quad(quad)
    try:
        new_blocks, straight, clean = analyse_scan(
            settings, image, quad=quad_arr, rotation=int(rotation or 0),
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    repeated = 0
    if new_blocks and all(b.get('type') == 'facsimile' for b in new_blocks):
        references = []
        existing_blocks = db.query(Block).filter_by(lecture_id=lecture.id, block_type='facsimile').all()
        fingerprints = {(b.meta or {}).get('fingerprint') for b in existing_blocks}
        exact_duplicate = all(block_fingerprint(b['png']) in fingerprints for b in new_blocks)
        for block in existing_blocks if not exact_duplicate else []:
            path = Path(settings.storage_dir) / block.png_path
            if path.is_file():
                previous = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
                if previous is not None:
                    references.append(previous)
        remaining, repeated = remove_repeated_regions(clean, references)
        if repeated:
            if remaining is None:
                new_blocks = []
                clean = np.full((220, 500, 3), 255, dtype=np.uint8)
            else:
                clean = remaining
                new_blocks = page_blocks(clean, 'Новый фрагмент после удаления совпадающих записей')
    plan = plan_for_lecture(db, settings, lecture, new_blocks)
    rel, digest = save_scan_image(settings, data)
    scan = Scan(
        lecture_id=lecture.id,
        source_path=rel,
        image_hash=digest,
        status="analysed",
        rotation=int(rotation or 0),
    )
    db.add(scan)
    db.flush()

    # save cleaned preview (straightened, background removed) for the UI
    proc_rel = f"processed/{scan.id}.png"
    proc_path = Path(settings.storage_dir) / proc_rel
    proc_path.parent.mkdir(parents=True, exist_ok=True)
    proc_ok, proc_buf = cv2.imencode(".png", clean)
    if proc_ok:
        proc_path.write_bytes(proc_buf.tobytes())
        scan.processed_path = proc_rel

    # stage every extracted block so apply can fetch PNG bytes by id
    pending_dir = Path(settings.storage_dir) / "pending" / scan.id
    pending_dir.mkdir(parents=True, exist_ok=True)
    pending_rows: list[PendingBlock] = []
    pending_by_idx: dict[int, PendingBlock] = {}
    for i, raw in enumerate(new_blocks):
        p_rel = f"pending/{scan.id}/{i}.png"
        (pending_dir / f"{i}.png").write_bytes(raw["png"])
        norm = _to_page(raw, i)
        pb = PendingBlock(
            scan_id=scan.id,
            idx=i,
            x=norm["x"],
            y=norm["y"],
            w=norm["w"],
            h=norm["h"],
            png_path=p_rel,
            ocr_text=raw.get("ocr_text", ""),
            semantic=raw.get("semantic", ""),
            block_type=norm["block_type"],
            fingerprint="",
        )
        db.add(pb)
        pending_rows.append(pb)
        pending_by_idx[i] = pb

    scan.status = "preview"
    scan.info = {
        "blocks_found": len(new_blocks),
        "brightness": float(clean.mean()) if clean.size else 0.0,
        "straightened": [int(straight.shape[1]), int(straight.shape[0])],
        "page_size": [PAGE_W, PAGE_H],
        "scale": SCALE,
        "duplicates_removed": repeated,
    }
    db.commit()

    public_plan = _plan_public(plan, pending_by_idx)
    # The plan already works on the notebook canvas: apply uses the same
    # coordinates, so tell the API where the first scan's blocks start.
    for item in public_plan:
        idx = item.get("new_index")
        pb = pending_by_idx.get(idx) if idx is not None else None
        if pb is not None:
            item["pending_token"] = f"{scan.id}/{idx}"

    return {
        "scan_id": scan.id,
        "plan": public_plan,
        "blocks_found": len(new_blocks),
        "preview_url": f"/api/files/scans/{scan.id}/processed",
        "source_url": f"/api/files/scans/{scan.id}/source",
        "info": scan.info,
    }


@router.post("/api/lectures/{lecture_id}/scan/apply")
def scan_apply(
    lecture_id: str,
    payload: dict,
    db: Session = Depends(get_db),
):
    """Apply a (possibly user-edited) plan. payload: {scan_id, plan:[...]}"""
    lecture = _lecture(db, lecture_id)
    settings = get_settings()
    scan_id = payload.get("scan_id")
    scan = db.get(Scan, scan_id) if scan_id else None
    if scan is None:
        raise HTTPException(status_code=404, detail="Scan not found")

    plan = payload.get("plan") or []
    for item in plan:
        new = item.get("new") or {}
        pending_id = new.get("pending_id")
        if pending_id:
            pb = db.get(PendingBlock, pending_id)
            if pb is not None:
                new["_png"] = (Path(settings.storage_dir) / pb.png_path).read_bytes()
                new.setdefault("ocr_text", pb.ocr_text)
                new.setdefault("semantic", pb.semantic)
                new.setdefault("block_type", pb.block_type)
        else:
            token = new.get("pending_token") or item.get("pending_token")
            if token and "/" in str(token):
                sid, idx = str(token).split("/")[-2:]
                pb = (
                    db.query(PendingBlock)
                    .filter_by(scan_id=sid, idx=int(idx))
                    .first()
                )
                if pb is not None:
                    new["_png"] = (Path(settings.storage_dir) / pb.png_path).read_bytes()
                    new.setdefault("ocr_text", pb.ocr_text)
                    new.setdefault("semantic", pb.semantic)
                    new.setdefault("block_type", pb.block_type)
        item["new"] = new

    events = apply_plan(db, settings, lecture, scan, plan)
    scan.status = "applied"
    purge_pending(db, settings, scan)
    db.commit()

    blocks = (
        db.query(Block).filter_by(lecture_id=lecture.id).order_by(Block.z_index).all()
    )
    return {
        "applied": len(events),
        "blocks": [BlockOut.model_validate(b).model_dump() for b in blocks],
    }


@router.post("/api/lectures/{lecture_id}/undo")
def undo(lecture_id: str, db: Session = Depends(get_db)):
    lecture = _lecture(db, lecture_id)
    reverted = undo_last_version(db, get_settings(), lecture)
    db.refresh(lecture)
    blocks = (
        db.query(Block).filter_by(lecture_id=lecture.id).order_by(Block.z_index).all()
    )
    return {
        "reverted": reverted,
        "page_count": lecture.page_count,
        "blocks": [BlockOut.model_validate(b).model_dump() for b in blocks],
    }


@router.post('/api/lectures/{lecture_id}/deduplicate')
def deduplicate_lecture(lecture_id: str, db: Session = Depends(get_db)):
    lecture = _lecture(db, lecture_id)
    changed = deduplicate_saved_pages(db, get_settings(), lecture)
    blocks = db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.z_index).all()
    return {'changed': changed, 'page_count': lecture.page_count,
            'blocks': [BlockOut.model_validate(b).model_dump() for b in blocks]}


@router.get("/api/files/blocks/{name}")
def get_block_file(name: str):
    settings = get_settings()
    p = Path(settings.storage_dir) / "blocks" / name
    if not p.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(p, media_type="image/png")


@router.get("/api/files/scans/{scan_id}/{kind}")
def get_scan_file(scan_id: str, kind: str, db: Session = Depends(get_db)):
    settings = get_settings()
    scan = db.get(Scan, scan_id)
    if scan is None:
        raise HTTPException(status_code=404, detail="Scan not found")
    if kind == "processed":
        rel = scan.processed_path
    elif kind == "source":
        rel = scan.source_path
    else:
        raise HTTPException(status_code=404, detail="Unknown file kind")
    p = Path(settings.storage_dir) / rel
    if not p.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(p, media_type="image/png")
