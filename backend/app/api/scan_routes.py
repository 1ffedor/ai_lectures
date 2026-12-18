from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.base import get_db
from app.models import Block, Lecture, Scan
from app.schemas import BlockOut
from app.services.scan import (
    _to_page,
    analyse_scan,
    apply_plan,
    decode_image,
    plan_for_lecture,
    save_scan_image,
    undo_last_version,
)

router = APIRouter()


def _lecture(db: Session, lecture_id: str) -> Lecture:
    lec = db.get(Lecture, lecture_id)
    if lec is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return lec


def _plan_public(plan: list[dict]) -> list[dict]:
    out = []
    for item in plan:
        d = {"action": item["action"], "confidence": item.get("confidence", 1.0)}
        if item.get("block_id"):
            d["block_id"] = item["block_id"]
        if item.get("new"):
            n = item["new"]
            d["new"] = {
                "x": n["x"], "y": n["y"], "w": n["w"], "h": n["h"],
                "ocr_text": n.get("ocr_text", ""), "semantic": n.get("semantic", ""),
            }
        out.append(d)
    return out


@router.post("/api/lectures/{lecture_id}/scan/preview")
async def scan_preview(
    lecture_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload board photo, run CV+OCR, return a *proposed* plan (not applied)."""
    lecture = _lecture(db, lecture_id)
    settings = get_settings()
    data = await file.read()
    try:
        image = decode_image(data)
    except ValueError:
        raise HTTPException(status_code=400, detail="Некорректное изображение")
    rel, digest = save_scan_image(settings, data)
    scan = Scan(lecture_id=lecture.id, source_path=rel, image_hash=digest, status="analysed")
    db.add(scan)
    db.commit()

    new_blocks = analyse_scan(settings, image)
    plan = plan_for_lecture(db, settings, lecture, new_blocks)
    # cache raw new blocks (with PNG bytes) on the scan for apply
    scan.status = "preview"
    db.commit()

    # store png bytes in memory only; for MVP re-encode via plan payload is not possible,
    # so we persist proposed blocks as pending files and return tokens.
    pending_dir = Path(settings.storage_dir) / "pending" / scan.id
    pending_dir.mkdir(parents=True, exist_ok=True)
    public_plan = _plan_public(plan)
    for i, item in enumerate(public_plan):
        new = item.get("new")
        if new is None:
            continue
        src = None
        # find matching raw block to write png
        for raw in new_blocks:
            # match by coordinates scaled
            rb = _to_page(raw, 0)
            if abs(rb["x"] - new["x"]) < 1e-6 and abs(rb["y"] - new["y"]) < 1e-6:
                src = raw
                break
        if src is None:
            continue
        (pending_dir / f"{i}.png").write_bytes(src["png"])
        item["pending_token"] = f"{scan.id}/{i}"

    return {"scan_id": scan.id, "plan": public_plan, "blocks_found": len(new_blocks)}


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
    # hydrate pending PNGs back into `new` items
    for item in plan:
        new = item.get("new") or {}
        token = item.get("pending_token")
        if token:
            idx = token.split("/")[-1]
            p = Path(settings.storage_dir) / "pending" / scan.id / f"{idx}.png"
            if p.exists():
                new["_png"] = p.read_bytes()
        item["new"] = new

    events = apply_plan(db, settings, lecture, scan, plan)
    scan.status = "applied"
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
    blocks = (
        db.query(Block).filter_by(lecture_id=lecture.id).order_by(Block.z_index).all()
    )
    return {"reverted": reverted, "blocks": [BlockOut.model_validate(b).model_dump() for b in blocks]}


@router.get("/api/files/blocks/{name}")
def get_block_file(name: str):
    settings = get_settings()
    p = Path(settings.storage_dir) / "blocks" / name
    if not p.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(p, media_type="image/png")
