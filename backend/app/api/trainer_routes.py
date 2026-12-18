import hashlib
from pathlib import Path
import cv2

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.base import get_db
from app.models import Trainer, TrainerAttempt
from app.services.trainer import DeepSeekTrainer
from app.services.trainer_prompt import build_document
from app.services.scan import decode_image
from app.services.simulation import generate_simulation

router = APIRouter()


@router.post('/api/trainer/simulate')
def trainer_simulate(file: UploadFile = File(...), lecture_id: str | None = Form(default=None), db: Session = Depends(get_db)):
    settings = get_settings()
    data = file.file.read()
    try:
        image = decode_image(data)
    except ValueError:
        raise HTTPException(status_code=400, detail='Некорректное изображение')
    ok, jpeg = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ok:
        raise HTTPException(status_code=400, detail='Не удалось подготовить фотографию')
    try:
        result = generate_simulation(settings, jpeg.tobytes())
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    rel = f'trainer/{hashlib.sha1(data).hexdigest()[:16]}.jpg'
    path = Path(settings.storage_dir) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(jpeg.tobytes())
    trainer = Trainer(lecture_id=lecture_id, image_path=rel, status='ready', topic=result['title'],
                      summary='', questions=[], config=result, source='tokenwave')
    db.add(trainer)
    db.commit()
    db.refresh(trainer)
    return {'trainer_id': trainer.id, **result}


@router.get('/api/trainer/{trainer_id}/simulation')
def trainer_simulation(trainer_id: str, db: Session = Depends(get_db)):
    trainer = _trainer_or_404(db, trainer_id)
    if not trainer.config.get('html'):
        raise HTTPException(status_code=404, detail='Симуляция не найдена')
    # Older DeepSeek apps store the markup, CSS and JavaScript separately.
    html = build_document(trainer.config) if trainer.config.get('javascript') else trainer.config['html']
    return {'trainer_id': trainer.id, 'title': trainer.config.get('title') or trainer.topic, 'html': html}


def _trainer_or_404(db: Session, trainer_id: str) -> Trainer:
    t = db.get(Trainer, trainer_id)
    if t is None:
        raise HTTPException(status_code=404, detail="Trainer not found")
    return t


@router.get("/api/trainer/models")
def trainer_models():
    """Selectable trainer models (configured via TRAINER_MODELS / TRAINER_MODEL)."""
    s = get_settings()
    return {"models": s.trainer_model_options, "default": s.trainer_model_options[0], "tokenwave": bool(s.tokenwave_api_key)}


@router.get('/api/trainer/saved')
def saved_trainers(lecture_id: str | None = None, db: Session = Depends(get_db)):
    """List completed runnable applications without sending their full source code."""
    query = db.query(Trainer).filter_by(status='ready')
    if lecture_id is not None:
        query = query.filter_by(lecture_id=lecture_id)
    trainers = query.order_by(Trainer.created_at.desc(), Trainer.id.desc()).all()
    return [
        {'trainer_id': t.id, 'lecture_id': t.lecture_id, 'title': t.config.get('title') or t.topic,
         'source': t.source, 'created_at': t.created_at.isoformat(), 'image_available': bool(t.image_path)}
        for t in trainers if t.config and t.config.get('html')
    ]


@router.post("/api/trainer/analyze")
def trainer_analyze(
    file: UploadFile = File(...),
    lecture_id: str | None = Form(default=None),
    model: str | None = Form(default=None),
    db: Session = Depends(get_db),
):
    """Photo -> topic + clarifying questions."""
    settings = get_settings()
    data = file.file.read()
    try:
        decode_image(data)
    except ValueError:
        raise HTTPException(status_code=400, detail="Некорректное изображение")

    analysis, source = DeepSeekTrainer(settings).analyze(data, model=settings.resolve_trainer_model(model))

    rel = f"trainer/{hashlib.sha1(data).hexdigest()[:16]}.png"
    path = Path(settings.storage_dir) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

    t = Trainer(
        lecture_id=lecture_id,
        image_path=rel,
        status="draft",
        topic=analysis["topic"],
        summary=analysis["summary"],
        questions=analysis["questions"],
        source=source,
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return {
        "trainer_id": t.id,
        "topic": t.topic,
        "summary": t.summary,
        "questions": t.questions,
        "source": t.source,
    }


@router.post("/api/trainer/{trainer_id}/answer")
def trainer_answer(trainer_id: str, payload: dict, db: Session = Depends(get_db)):
    """Answers -> generated live web app (html/css/js)."""
    t = _trainer_or_404(db, trainer_id)
    settings = get_settings()
    path = Path(settings.storage_dir) / t.image_path
    image = path.read_bytes() if path.is_file() else b""
    answers = payload.get("answers") or {}
    if not isinstance(answers, dict):
        answers = {}
    cfg, source = DeepSeekTrainer(settings).generate(
        image, answers, model=settings.resolve_trainer_model(payload.get("model"))
    )
    t.config = cfg
    t.source = source
    t.status = "ready"
    db.commit()
    db.refresh(t)
    return {
        "trainer_id": t.id,
        "status": t.status,
        "app": t.config,
        "document": build_document(t.config),
        "source": t.source,
    }


@router.get("/api/trainer/{trainer_id}")
def trainer_get(trainer_id: str, db: Session = Depends(get_db)):
    t = _trainer_or_404(db, trainer_id)
    return {
        "trainer_id": t.id,
        "status": t.status,
        "topic": t.topic,
        "summary": t.summary,
        "questions": t.questions,
        "app": t.config,
        "document": build_document(t.config) if t.config else "",
        "source": t.source,
    }


@router.delete('/api/trainer/{trainer_id}', status_code=204)
def delete_trainer(trainer_id: str, db: Session = Depends(get_db)):
    trainer = _trainer_or_404(db, trainer_id)
    db.query(TrainerAttempt).filter_by(trainer_id=trainer_id).delete(synchronize_session=False)
    db.delete(trainer)
    db.commit()
    return Response(status_code=204)


@router.post("/api/trainer/{trainer_id}/attempt")
def trainer_attempt(trainer_id: str, payload: dict, db: Session = Depends(get_db)):
    t = _trainer_or_404(db, trainer_id)
    attempt = TrainerAttempt(
        trainer_id=t.id,
        score=int(payload.get("score") or 0),
        total=int(payload.get("total") or 0),
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)
    return {"id": attempt.id, "score": attempt.score, "total": attempt.total}


@router.get("/api/files/trainers/{trainer_id}/image")
def trainer_image(trainer_id: str, db: Session = Depends(get_db)):
    t = _trainer_or_404(db, trainer_id)
    p = Path(get_settings().storage_dir) / t.image_path
    if not p.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(p, media_type='image/jpeg' if p.suffix.lower() in ('.jpg', '.jpeg') else 'image/png')
