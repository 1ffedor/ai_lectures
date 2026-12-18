from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def _make_engine(url: str):
    if url.startswith("sqlite"):
        # make relative sqlite paths land in data/ regardless of the cwd
        prefix = "sqlite:///"
        if url.startswith(prefix) and not url.startswith("sqlite:////"):
            raw = url[len(prefix):]
            if raw and not raw.startswith(":memory:"):
                p = Path(raw)
                if not p.is_absolute():
                    p = Path(__file__).resolve().parents[2] / p
                p.parent.mkdir(parents=True, exist_ok=True)
                url = f"{prefix}{p.as_posix()}"
        return create_engine(url, connect_args={"check_same_thread": False})
    return create_engine(url)


def get_engine():
    return _make_engine(get_settings().database_url)


def init_db(engine=None) -> None:
    from app import models  # noqa: F401  (register mappers)

    eng = engine or get_engine()
    Base.metadata.create_all(eng)


_SessionLocal: sessionmaker | None = None


def get_sessionmaker(engine=None) -> sessionmaker:
    global _SessionLocal
    if engine is not None:
        return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    db = get_sessionmaker()()
    try:
        yield db
    finally:
        db.close()
