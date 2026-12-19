import hashlib
import json as jsonlib
import re
import time
from pathlib import Path
import cv2

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.db.base import get_db, get_sessionmaker
from app.models import Trainer, TrainerAttempt
from app.services.trainer import DeepSeekTrainer
from app.services.trainer_prompt import build_document
from app.services.scan import decode_image
from app.services.simulation import generate_simulation, photo_has_material, stream_simulation

router = APIRouter()


def _stage_for(html: str) -> str:
    """Human-readable stage of the streaming HTML, for the progress log."""
    if re.search(r'</script\s*>', html, re.I):
        return 'Готово: HTML и скрипты получены'
    if re.search(r'<script\b', html, re.I):
        return 'Пишем логику (JavaScript)…'
    if re.search(r'</style\s*>', html, re.I):
        return 'Пишем разметку (HTML)…'
    if re.search(r'<style\b', html, re.I):
        return 'Пишем стили (CSS)…'
    if re.search(r'<body\b', html, re.I):
        return 'Пишем разметку (HTML)…'
    if re.search(r'<head\b', html, re.I):
        return 'Пишем заголовок и стили…'
    return 'Модель отвечает…'


def _progress_events(config: dict | None) -> list[dict]:
    events = (config or {}).get('events')
    return events if isinstance(events, list) else []


def _run_simulation(trainer_id: str, jpeg: bytes, session_factory=None) -> None:
    """Generate the interactive app in the background and persist the result.

    Runs in its own DB session so it survives after the HTTP response is sent
    (the user may already have navigated to another page/tab). While the model
    streams HTML, streamed char counts and a progress event log are written to
    `config`, so the polling/SSE clients can show live progress.
    """
    factory = session_factory or get_sessionmaker()
    db = factory()
    try:
        trainer = db.get(Trainer, trainer_id)
        if trainer is None:
            return
        started = time.monotonic()
        events: list[dict] = [{'t': 0.0, 'stage': 'Отправляем фото модели…', 'chars': 0}]

        def _save_progress(draft: str = '') -> None:
            trainer.config = {'progress': {'chars': last_chars, 'stage': last_stage}, 'events': events,
                              'draft_html': draft}
            db.commit()

        last_chars = 0
        last_stage = 'Отправляем фото модели…'
        last_saved = 0
        last_save_at = 0.0
        last_draft = ''

        def on_progress(html: str, chars: int) -> None:
            nonlocal last_chars, last_stage, last_saved, last_save_at, last_draft
            stage = _stage_for(html)
            if stage != last_stage:
                events.append({'t': round(time.monotonic() - started, 1), 'stage': stage, 'chars': chars})
            last_chars = chars
            last_stage = stage
            # Throttle DB writes but always record the first chunk.
            now = time.monotonic()
            if last_saved and chars - last_saved < 512 and now - last_save_at < 0.5:
                return
            last_saved, last_save_at = chars, now
            last_draft = html
            _save_progress(draft=html)

        _save_progress()
        settings = get_settings()
        usable, reason = photo_has_material(settings, jpeg)
        if not usable:
            events.append({'t': round(time.monotonic() - started, 1), 'stage': 'Фото не подходит', 'chars': 0})
            trainer.status = 'error'
            trainer.config = {'error': f'На фото нет читаемого учебного материала: {reason}. Попробуйте переснять доску.',
                              'events': events, 'progress': {'chars': 0, 'stage': 'Фото не подходит'}}
            db.commit()
            return
        try:
            result = stream_simulation(settings, jpeg, on_progress=on_progress)
        except Exception as exc:  # noqa: BLE001 — record any failure for the client
            trainer.status = 'error'
            trainer.config = {'error': str(exc), 'events': events, 'progress': {'chars': last_chars, 'stage': last_stage},
                              'draft_html': last_draft}
            db.commit()
            return
        events.append({'t': round(time.monotonic() - started, 1), 'stage': 'Готово', 'chars': len(result.get('html', ''))})
        trainer.config = {**result, 'events': events,
                          'progress': {'chars': len(result.get('html', '')), 'stage': 'Готово'}}
        trainer.topic = result.get('title') or trainer.topic
        trainer.status = 'ready'
        db.commit()
    finally:
        db.close()


@router.post('/api/trainer/simulate')
def trainer_simulate(file: UploadFile = File(...), lecture_id: str | None = Form(default=None), db: Session = Depends(get_db)):
    """Start generation from a board photo. Returns immediately with a trainer
    card (status='generating'); poll GET /api/trainer/{id} for completion.
    """
    settings = get_settings()
    data = file.file.read()
    try:
        image = decode_image(data)
    except ValueError:
        raise HTTPException(status_code=400, detail='Некорректное изображение')
    ok, jpeg = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ok:
        raise HTTPException(status_code=400, detail='Не удалось подготовить фотографию')
    rel = f'trainer/{hashlib.sha1(data).hexdigest()[:16]}.jpg'
    path = Path(settings.storage_dir) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(jpeg.tobytes())
    trainer = Trainer(lecture_id=lecture_id, image_path=rel, status='generating', topic='Тренажёр готовится…',
                      summary='', questions=[], config={}, source='tokenwave')
    db.add(trainer)
    db.commit()
    db.refresh(trainer)
    import threading
    session_factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    threading.Thread(target=_run_simulation, args=(trainer.id, jpeg.tobytes(), session_factory), daemon=True).start()
    return {'trainer_id': trainer.id, 'status': trainer.status, 'title': trainer.topic, 'html': '', 'pending': True}


@router.post('/api/trainer/{trainer_id}/simulate')
def trainer_simulate_existing(trainer_id: str, db: Session = Depends(get_db)):
    """Generate an interactive model for an existing trainer (e.g. a trainer block on a board)."""
    trainer = _trainer_or_404(db, trainer_id)
    if trainer.status == 'ready' and (trainer.config or {}).get('html'):
        return {'trainer_id': trainer.id, 'status': 'ready', 'title': trainer.topic, 'html': '', 'pending': False}
    if trainer.status == 'generating':
        return {'trainer_id': trainer.id, 'status': 'generating', 'title': trainer.topic, 'html': '', 'pending': True}
    path = Path(get_settings().storage_dir) / (trainer.image_path or '')
    if not trainer.image_path or not path.is_file():
        raise HTTPException(status_code=404, detail='Исходное изображение тренажёра не найдено')
    trainer.status = 'generating'
    trainer.config = {}
    db.commit()
    import threading
    session_factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    threading.Thread(target=_run_simulation, args=(trainer.id, path.read_bytes(), session_factory), daemon=True).start()
    return {'trainer_id': trainer.id, 'status': trainer.status, 'title': trainer.topic, 'html': '', 'pending': True}


@router.get('/api/trainer/{trainer_id}/simulation')
def trainer_simulation(trainer_id: str, db: Session = Depends(get_db)):
    trainer = _trainer_or_404(db, trainer_id)
    if trainer.status == 'generating':
        cfg = trainer.config or {}
        draft = cfg.get('draft_html', '')
        return {'trainer_id': trainer.id, 'status': 'generating', 'title': trainer.topic,
                'html': '', 'draft_html': draft, 'draft_chars': len(draft),
                'progress': cfg.get('progress'), 'events': cfg.get('events') or []}
    if trainer.status == 'error':
        cfg = trainer.config or {}
        return {'trainer_id': trainer.id, 'status': 'error', 'title': trainer.topic, 'html': '',
                'error': cfg.get('error', 'Не удалось создать тренажёр'),
                'progress': cfg.get('progress'), 'events': cfg.get('events') or []}
    if not trainer.config.get('html'):
        raise HTTPException(status_code=404, detail='Симуляция не найдена')
    # Older DeepSeek apps store the markup, CSS and JavaScript separately.
    html = build_document(trainer.config) if trainer.config.get('javascript') else trainer.config['html']
    return {'trainer_id': trainer.id, 'status': 'ready', 'title': trainer.config.get('title') or trainer.topic, 'html': html,
            'progress': trainer.config.get('progress'), 'events': trainer.config.get('events') or []}


def _sse(payload: dict) -> str:
    return 'data: ' + jsonlib.dumps(payload, ensure_ascii=False) + '\n\n'


@router.get('/api/trainer/{trainer_id}/events')
def trainer_events(trainer_id: str, db: Session = Depends(get_db)):
    """Server-Sent Events stream with live progress of a trainer generation.

    Emits `progress` events while generating and a final `ready`/`error` event,
    then closes the stream. Works even if the client reconnects late: the
    current state is sent immediately.
    """
    _trainer_or_404(db, trainer_id)
    session_factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)

    def event_stream():
        sent_events = 0
        sent_chars = -1
        with session_factory() as live:
            # Read fresh rows on every tick (the generator thread commits them).
            while True:
                live.expire_all()
                t = live.get(Trainer, trainer_id)
                if t is None:
                    yield _sse({'status': 'error', 'error': 'Тренажёр удалён'})
                    return
                cfg = t.config or {}
                events = _progress_events(cfg)
                # Send any new progress-log lines.
                while sent_events < len(events):
                    yield _sse({'status': 'generating', 'event': events[sent_events], 'events': events})
                    sent_events += 1
                progress = cfg.get('progress') or {}
                chars = int(progress.get('chars') or 0)
                if t.status == 'ready':
                    html = build_document(cfg) if cfg.get('javascript') else cfg.get('html', '')
                    yield _sse({'status': 'ready', 'title': cfg.get('title') or t.topic,
                                'html': html, 'events': events})
                    return
                if t.status == 'error':
                    yield _sse({'status': 'error', 'error': cfg.get('error', 'Не удалось создать тренажёр'), 'events': events})
                    return
                if chars != sent_chars:
                    sent_chars = chars
                yield _sse({'status': 'generating', 'chars': chars,
                            'stage': progress.get('stage') or 'Модель отвечает…', 'events': events})
                time.sleep(0.5)

    return StreamingResponse(event_stream(), media_type='text/event-stream',
                             headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})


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
    """List trainer cards (ready apps plus in-progress ones) without full source code."""
    query = db.query(Trainer).filter(Trainer.status.in_(['ready', 'generating', 'error']))
    if lecture_id is not None:
        query = query.filter_by(lecture_id=lecture_id)
    trainers = query.order_by(Trainer.created_at.desc(), Trainer.id.desc()).all()
    rows = []
    for t in trainers:
        ready = t.status == 'ready' and bool(t.config and t.config.get('html'))
        if t.status == 'ready' and not ready:
            continue
        title = (t.config.get('title') if t.config else None) or t.topic
        rows.append({
            'trainer_id': t.id, 'lecture_id': t.lecture_id, 'title': title,
            'source': t.source, 'status': t.status, 'created_at': t.created_at.isoformat(),
            'image_available': bool(t.image_path),
        })
    return rows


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
        "error": (t.config or {}).get("error") if t.status == "error" else None,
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
