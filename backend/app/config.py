from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(_BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    database_url: str = "sqlite:///./data/boardsync.db"
    storage_dir: str = "./data"
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-chat"
    deepseek_timeout: float = 60.0

    # Vision-capable model used by the interactive trainer (falls back to
    # deepseek_model when empty).
    trainer_model: str = "deepseek-flash"

    ocr_provider: str = ""
    ocr_api_key: str = ""
    ocr_app_id: str = ""
    tokenwave_api_key: str = ""
    tokenwave_base_url: str = "https://api.tokenwave.ru/v1"
    tokenwave_model: str = "gpt-6.2-sol"
    tokenwave_reasoning_effort: str = "medium"

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
