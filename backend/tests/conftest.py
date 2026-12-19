import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

os.environ["APP_ENV"] = "test"
os.environ["TOKENWAVE_API_KEY"] = ""
# Tests must never call the real LLM APIs: the developer .env may carry live keys.
os.environ["DEEPSEEK_API_KEY"] = ""
os.environ["TRAINER_API_KEY"] = ""

from app import models  # noqa: E402,F401  (register mappers before create_all)
from app.db.base import Base, get_db  # noqa: E402


@pytest.fixture()
def temp_db(tmp_path: Path):
    db_file = tmp_path / "test.db"
    engine = create_engine(
        f"sqlite:///{db_file}", connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    yield engine, TestingSession
    engine.dispose()


@pytest.fixture()
def client(temp_db, tmp_path):
    from app.config import get_settings
    from app.main import create_app

    # point settings at the temp storage, no real files
    get_settings.cache_clear()
    s = get_settings()
    s.app_env = "test"
    s.storage_dir = str(tmp_path)

    engine, TestingSession = temp_db

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app = create_app()
    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as c:
        yield c
    get_settings.cache_clear()
