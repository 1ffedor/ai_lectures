from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.api.scan_routes import router as scan_router
from app.api.schedule_routes import router as schedule_router
from app.api.trainer_routes import router as trainer_router
from app.config import get_settings
from app.db.base import init_db


@asynccontextmanager
async def lifespan(_: FastAPI):
    if get_settings().app_env != "test":
        init_db()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="BoardSync AI", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    app.include_router(scan_router)
    app.include_router(schedule_router)
    app.include_router(trainer_router)
    return app


app = create_app()
