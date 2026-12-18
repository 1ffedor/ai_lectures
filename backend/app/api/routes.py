from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.base import get_db
from app.models import Block, Discipline, Lecture
from app.schemas import (
    BlockOut,
    BlockUpdate,
    DisciplineCreate,
    DisciplineOut,
    DisciplineUpdate,
    LectureCreate,
    LectureDetail,
    LectureOut,
    LectureUpdate,
)

router = APIRouter()


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "boardsync-backend"}


def _get_or_404(db: Session, model, obj_id: str):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{model.__name__} not found")
    return obj


# --- Disciplines ---


@router.post("/api/disciplines", response_model=DisciplineOut, status_code=201)
def create_discipline(payload: DisciplineCreate, db: Session = Depends(get_db)):
    d = Discipline(title=payload.title, description=payload.description)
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


@router.get(
    "/api/disciplines/{discipline_id}/lectures", response_model=list[LectureOut]
)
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
        db.query(Block).filter_by(lecture_id=lecture_id).order_by(Block.z_index).all()
    )
    data = LectureOut.model_validate(lec).model_dump()
    data["blocks"] = [BlockOut.model_validate(b).model_dump() for b in blocks]
    return data


@router.patch("/api/lectures/{lecture_id}", response_model=LectureOut)
def update_lecture(lecture_id: str, payload: LectureUpdate, db: Session = Depends(get_db)):
    lec = _get_or_404(db, Lecture, lecture_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(lec, field, value)
    db.commit()
    db.refresh(lec)
    return lec


@router.delete("/api/lectures/{lecture_id}", status_code=204)
def delete_lecture(lecture_id: str, db: Session = Depends(get_db)):
    lec = _get_or_404(db, Lecture, lecture_id)
    db.delete(lec)
    db.commit()


# --- Blocks ---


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


@router.delete("/api/blocks/{block_id}", status_code=204)
def delete_block(block_id: str, db: Session = Depends(get_db)):
    b = _get_or_404(db, Block, block_id)
    db.delete(b)
    db.commit()
