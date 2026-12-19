from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse, Response
from pathlib import Path
from urllib.parse import quote
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.base import get_db
from app.models import Block, Discipline, Lecture, Scan, SyncEvent, Trainer
from app.schemas import (
    AnnotationCreate,
    BlockOut,
    BlockUpdate,
    DisciplineCreate,
    TrainerBlockCreate,
    DisciplineOut,
    DisciplineUpdate,
    LectureCreate,
    LectureChatRequest,
    LectureDetail,
    LectureOut,
    LectureUpdate,
    ScanInfo,
)
from app.services.lecture_chat import answer_lecture
from app.services.notebook_pdf import export_notebook

router = APIRouter()

# How far a drawing may extend beyond the page's A4 box (in page px). The board is
# infinite; this is only a sanity bound so a stray coordinate cannot explode the canvas.
MAX_GROW = 2400


@router.get("/health")
def health() -> dict:
    settings = get_settings()
    return {
        "status": "ok",
        "service": "boardsync-backend",
        "ai": {
            "deepseek_configured": bool(settings.deepseek_api_key),
            "model": settings.deepseek_model,
            "trainer_model": settings.trainer_model or settings.deepseek_model,
            "ocr_provider": settings.ocr_provider or "none",
        },
    }


def _get_or_404(db: Session, model, obj_id: str):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{model.__name__} not found")
    return obj


# --- Disciplines ---


@router.post("/api/disciplines", response_model=DisciplineOut, status_code=201)
def create_discipline(payload: DisciplineCreate, db: Session = Depends(get_db)):
    d = Discipline(title=payload.title, description=payload.description, color=payload.color)
    db.add(d)
    db.commit()
    db.refresh(d)
    return d


@router.get("/api/disciplines", response_model=list[DisciplineOut])
def list_disciplines(db: Session = Depends(get_db)):
    return db.query(Discipline).order_by(Discipline.created_at.desc()).all()


@router.get("/api/disciplines/{discipline_id}", response_model=DisciplineOut)
def get_discipline(discipline_id: str, db: Session = Depends(get_db)):
    return _get_or_404(db, Discipline, discipline_id)


@router.patch("/api/disciplines/{discipline_id}", response_model=DisciplineOut)
def update_discipline(discipline_id: str, payload: DisciplineUpdate, db: Session = Depends(get_db)):
    d = _get_or_404(db, Discipline, discipline_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(d, field, value)
    db.commit()
    db.refresh(d)
    return d


@router.delete("/api/disciplines/{discipline_id}", status_code=204)
def delete_discipline(discipline_id: str, db: Session = Depends(get_db)):
    d = _get_or_404(db, Discipline, discipline_id)
    db.delete(d)
    db.commit()
    return JSONResponse(status_code=204, content=None)


# --- Lectures ---


@router.post(
    "/api/disciplines/{discipline_id}/lectures", response_model=LectureOut, status_code=201
)
def create_lecture(discipline_id: str, payload: LectureCreate, db: Session = Depends(get_db)):
    _get_or_404(db, Discipline, discipline_id)
    lec = Lecture(
        discipline_id=discipline_id, title=payload.title, paper_style=payload.paper_style
    )
    db.add(lec)
    db.commit()
    db.refresh(lec)
    return lec


@router.get("/api/disciplines/{discipline_id}/lectures", response_model=list[LectureOut])
def list_lectures(discipline_id: str, db: Session = Depends(get_db)):
    _get_or_404(db, Discipline, discipline_id)
    return (
        db.query(Lecture)
        .filter_by(discipline_id=discipline_id)
        .order_by(Lecture.created_at.desc())
        .all()
    )


@router.get("/api/lectures/{lecture_id}", response_model=LectureDetail)
def get_lecture(lecture_id: str, db: Session = Depends(get_db)):
    lec = _get_or_404(db, Lecture, lecture_id)
    blocks = (
        db.query(Block)
        .filter_by(lecture_id=lecture_id)
        .order_by(Block.page, Block.z_index)
        .all()
    )
    data = LectureOut.model_validate(lec).model_dump()
    data['board_grow'] = (lec.meta or {}).get('board_grow', {})
    data["blocks"] = [BlockOut.model_validate(b).model_dump() for b in blocks]
    return data


@router.post('/api/lectures/{lecture_id}/chat')
def lecture_chat(lecture_id: str, payload: LectureChatRequest, db: Session = Depends(get_db)):
    lecture = _get_or_404(db, Lecture, lecture_id)
    if payload.page >= lecture.page_count:
        raise HTTPException(status_code=400, detail='Лист не найден')
    blocks = db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.z_index).all()
    try:
        return {'answer': answer_lecture(get_settings(), lecture.title, blocks, payload), 'model': 'deepseek-flash'}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get('/api/lectures/{lecture_id}/pdf')
def lecture_pdf(lecture_id: str, db: Session = Depends(get_db)):
    lecture = _get_or_404(db, Lecture, lecture_id)
    blocks = db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.page, Block.z_index).all()
    document = export_notebook(get_settings(), lecture, blocks)
    filename = quote(lecture.title + '.pdf', safe='')
    return Response(content=document, media_type='application/pdf', headers={
        'Content-Disposition': f"attachment; filename=notebook.pdf; filename*=UTF-8''{filename}",
        'Cache-Control': 'no-store',
    })


@router.patch("/api/lectures/{lecture_id}", response_model=LectureOut)
def update_lecture(lecture_id: str, payload: LectureUpdate, db: Session = Depends(get_db)):
    lec = _get_or_404(db, Lecture, lecture_id)
    data = payload.model_dump(exclude_unset=True)
    grow = data.pop('board_grow', None)
    for field, value in data.items():
        setattr(lec, field, value)
    if grow is not None:
        # The board extension is stored as a per-lecture map: {page: {left, right, bottom}}.
        # Values are clamped to the same limit as annotation coordinates.
        clean: dict[str, dict[str, float]] = {}
        for page_key, bounds in grow.items():
            try:
                page_index = int(page_key)
            except (TypeError, ValueError):
                continue
            if page_index < 0 or page_index >= max(1, lec.page_count):
                continue
            entry = {k: round(max(0.0, min(float(bounds.get(k, 0) or 0), MAX_GROW)), 1) for k in ('left', 'right', 'bottom')}
            if any(entry.values()):
                clean[str(page_index)] = entry
        lec.meta = {**(lec.meta or {}), 'board_grow': clean}
    db.commit()
    db.refresh(lec)
    return lec


@router.delete("/api/lectures/{lecture_id}", status_code=204)
def delete_lecture(lecture_id: str, db: Session = Depends(get_db)):
    lec = _get_or_404(db, Lecture, lecture_id)
    db.delete(lec)
    db.commit()
    return JSONResponse(status_code=204, content=None)


# --- Blocks ---


@router.post('/api/lectures/{lecture_id}/annotations', response_model=BlockOut, status_code=201)
def create_annotation(lecture_id: str, payload: AnnotationCreate, db: Session = Depends(get_db)):
    lecture = _get_or_404(db, Lecture, lecture_id)
    points = payload.points
    # The drawing field is infinite in all directions: points may be negative (left/up)
    # or beyond the A4 box (right/down). A generous bound keeps a stray value in check.
    if len(points) % 2 or any(not -MAX_GROW <= x <= 794 + MAX_GROW for x in points[::2]) or any(not -MAX_GROW <= y <= 1123 + MAX_GROW for y in points[1::2]):
        raise HTTPException(status_code=400, detail='Координаты рисунка вне поля')
    if payload.page >= lecture.page_count:
        raise HTTPException(status_code=400, detail='Лист не найден')
    existing = db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.z_index.desc()).first()
    block = Block(lecture_id=lecture_id, page=payload.page, x=0, y=0, w=0, h=0,
                  z_index=(existing.z_index + 1 if existing else 1), png_path='', block_type='annotation',
                  meta={'tool': payload.tool, 'color': payload.color, 'width': payload.width, 'points': points})
    db.add(block)
    db.commit()
    db.refresh(block)
    return block


@router.post('/api/lectures/{lecture_id}/trainer-blocks', response_model=BlockOut, status_code=201)
def create_trainer_block(lecture_id: str, payload: TrainerBlockCreate, db: Session = Depends(get_db)):
    """Attach a trainer widget to a rectangular board region (idro-style).

    Either an existing trainer_id or a cropped region image is passed; when only the
    image is given a generating trainer is created from it so the widget is live.
    """
    lecture = _get_or_404(db, Lecture, lecture_id)
    if payload.page >= lecture.page_count:
        raise HTTPException(status_code=400, detail='Лист не найден')
    if payload.x + payload.w > 794 + 1 or payload.y + payload.h > 1123 + 1:
        raise HTTPException(status_code=400, detail='Координаты тренажёра вне листа')
    trainer: Trainer | None = None
    if payload.trainer_id:
        trainer = db.get(Trainer, payload.trainer_id)
        if trainer is None:
            raise HTTPException(status_code=404, detail='Тренажёр не найден')
    elif payload.image:
        import base64
        from pathlib import Path
        import hashlib
        from app.config import get_settings

        raw = payload.image.split(',', 1)[-1]
        try:
            data = base64.b64decode(raw)
        except Exception:
            raise HTTPException(status_code=400, detail='Некорректное изображение фрагмента')
        rel = f'trainer/{hashlib.sha1(data).hexdigest()[:16]}.jpg'
        path = Path(get_settings().storage_dir) / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        trainer = Trainer(lecture_id=lecture_id, image_path=rel, status='draft',
                          topic=payload.title or 'Тренажёр по фрагменту', summary='',
                          questions=[], config={}, source='region')
        db.add(trainer)
        db.flush()
    existing = db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.z_index.desc()).first()
    block = Block(
        lecture_id=lecture_id, page=payload.page, x=payload.x, y=payload.y, w=payload.w, h=payload.h,
        z_index=(existing.z_index + 1 if existing else 1), png_path='', block_type='trainer',
        ocr_text='', semantic=payload.title or (trainer.topic if trainer else 'Тренажёр'),
        meta={'trainer_id': trainer.id if trainer else None, 'kind': payload.kind, 'title': payload.title},
    )
    db.add(block)
    db.commit()
    db.refresh(block)
    return block


@router.patch("/api/blocks/{block_id}", response_model=BlockOut)
def update_block(block_id: str, payload: BlockUpdate, db: Session = Depends(get_db)):
    b = _get_or_404(db, Block, block_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(b, field, value)
    if b.page >= b.lecture.page_count:
        b.lecture.page_count = b.page + 1
    db.commit()
    db.refresh(b)
    return b


@router.get("/api/blocks/{block_id}/image")
def block_image(block_id: str, db: Session = Depends(get_db)):
    """Raw PNG of a handwriting/scan block, so the client can crop it for a question or a trainer."""
    b = _get_or_404(db, Block, block_id)
    path = Path(get_settings().storage_dir) / (b.png_path or '')
    if not b.png_path or not path.is_file():
        raise HTTPException(status_code=404, detail='Изображение блока не найдено')
    return Response(content=path.read_bytes(), media_type='image/png', headers={'Cache-Control': 'private, max-age=3600'})


@router.delete("/api/blocks/{block_id}", status_code=204)
def delete_block(block_id: str, db: Session = Depends(get_db)):
    b = _get_or_404(db, Block, block_id)
    lec = b.lecture
    db.delete(b)
    db.flush()
    if lec is not None and b.block_type != 'annotation':
        remaining = db.query(Block.page).filter_by(lecture_id=lec.id).order_by(Block.page.desc()).first()
        lec.page_count = max(1, (remaining[0] + 1) if remaining else 1)
    db.commit()
    return JSONResponse(status_code=204, content=None)


# --- Scans & history ---


@router.get("/api/lectures/{lecture_id}/scans", response_model=list[ScanInfo])
def list_scans(lecture_id: str, db: Session = Depends(get_db)):
    _get_or_404(db, Lecture, lecture_id)
    return (
        db.query(Scan)
        .filter_by(lecture_id=lecture_id)
        .order_by(Scan.created_at.desc())
        .all()
    )


@router.get("/api/lectures/{lecture_id}/history")
def list_history(lecture_id: str, db: Session = Depends(get_db)):
    _get_or_404(db, Lecture, lecture_id)
    rows = (
        db.query(SyncEvent)
        .filter_by(lecture_id=lecture_id)
        .order_by(SyncEvent.created_at.desc(), SyncEvent.version.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "id": e.id,
            "action": e.action,
            "block_id": e.block_id,
            "scan_id": e.scan_id,
            "version": e.version,
            "created_at": e.created_at,
        }
        for e in rows
    ]
