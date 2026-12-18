"""Schedule import: parse a schedule file/URL and create disciplines for its subjects."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.db.base import get_db
from app.models import Discipline
from app.schemas import DisciplineOut, ScheduleImportRequest, ScheduleImportResult
from app.services import schedule as schedule_service

router = APIRouter(prefix="/api/schedule", tags=["schedule"])


def _apply(entries, create_subjects: bool, db: Session) -> ScheduleImportResult:
    subjects = schedule_service.unique_subjects(entries)
    created: list[Discipline] = []
    existing: list[Discipline] = []
    if create_subjects and subjects:
        known = {d.title.strip().lower(): d for d in db.query(Discipline).all()}
        for subject in subjects:
            discipline = known.get(subject.strip().lower())
            if discipline is not None:
                existing.append(discipline)
                continue
            discipline = Discipline(title=subject, description="")
            db.add(discipline)
            db.flush()
            known[subject.strip().lower()] = discipline
            created.append(discipline)
        db.commit()
        for discipline in created + existing:
            db.refresh(discipline)
    return ScheduleImportResult(
        entries=schedule_service.to_dicts(entries),
        subjects=subjects,
        created=[DisciplineOut.model_validate(d) for d in created],
        existing=[DisciplineOut.model_validate(d) for d in existing],
    )


@router.post("/import", response_model=ScheduleImportResult)
def import_from_body(payload: ScheduleImportRequest, db: Session = Depends(get_db)):
    """Import from raw schedule text (ICS) or a public URL to an ICS/CSV/XLSX file."""
    if payload.url:
        try:
            data, name = schedule_service.fetch_url(payload.url)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except OSError as exc:
            raise HTTPException(status_code=502, detail=f"Не удалось загрузить расписание: {exc}") from exc
        try:
            entries = schedule_service.parse_schedule_bytes(data, name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    elif payload.text:
        entries = schedule_service.parse_schedule_text(payload.text)
    else:
        raise HTTPException(status_code=400, detail="Укажите ссылку или текст расписания")
    if not entries:
        raise HTTPException(status_code=400, detail="Не удалось распознать расписание — проверьте формат")
    return _apply(entries, payload.create_subjects, db)


@router.post("/upload", response_model=ScheduleImportResult)
async def import_from_file(
    file: UploadFile = File(...),
    create_subjects: bool = True,
    db: Session = Depends(get_db),
):
    data = await file.read()
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Файл расписания слишком большой")
    try:
        entries = schedule_service.parse_schedule_bytes(data, file.filename or "")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not entries:
        raise HTTPException(status_code=400, detail="Не удалось распознать расписание — проверьте формат")
    return _apply(entries, create_subjects, db)
