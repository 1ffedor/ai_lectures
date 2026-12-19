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
    # Generation of a full HTML/CSS/JS app is slow: give it its own timeout.
    trainer_generate_timeout: float = 420.0
    # Optional separate provider for the trainer. When set, the trainer uses
    # these credentials instead of the DeepSeek ones (e.g. an OpenAI-compatible
    # endpoint). Leave empty to reuse DeepSeek.
    trainer_api_key: str = ""
    trainer_base_url: str = ""
    # Comma-separated list of selectable trainer models, e.g.
    # "deepseek-flash,gpt-6.3-astra,gpt-6.2-sol". First entry is the default.
    trainer_models: str = ""

    ocr_provider: str = ""
    ocr_api_key: str = ""
    ocr_app_id: str = ""
    tokenwave_api_key: str = ""
    tokenwave_base_url: str = "https://api.tokenwave.ru/v1"
    tokenwave_model: str = "gpt-6.2-sol"
    # Reasoning effort for text-only calls (lecture generation).
    tokenwave_reasoning_effort: str = "medium"
    # Reasoning effort for the HTML simulation generator. "low" cuts the
    # generation time roughly in half vs "medium" with the same quality on
    # typical boards; raise it back to "medium" if you need more reasoning.
    tokenwave_simulation_effort: str = "low"
    # Streaming generation timeout for a full HTML app.
    tokenwave_simulation_timeout: float = 300.0
    # Output budget for the generated app (a full HTML/CSS/JS file is long;
    # DeepSeek defaults are too small and truncate the document mid-script).
    simulation_max_tokens: int = 16000

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]

    @property
    def trainer_effective_key(self) -> str:
        return self.trainer_api_key or self.deepseek_api_key

    @property
    def simulation_provider(self) -> str:
        """Which API generates the inline trainer app: `tokenwave` when a key is set, else `deepseek`."""
        if self.tokenwave_api_key:
            return "tokenwave"
        return "deepseek" if self.trainer_effective_key else ""

    @property
    def simulation_base_url(self) -> str:
        if self.simulation_provider == "tokenwave":
            return self.tokenwave_base_url.rstrip("/")
        return self.trainer_effective_base_url

    @property
    def simulation_api_key(self) -> str:
        if self.simulation_provider == "tokenwave":
            return self.tokenwave_api_key
        return self.trainer_effective_key

    @property
    def simulation_model(self) -> str:
        if self.simulation_provider == "tokenwave":
            return self.tokenwave_model
        return self.trainer_model or self.deepseek_model

    @property
    def simulation_timeout(self) -> float:
        if self.simulation_provider == "tokenwave":
            return self.tokenwave_simulation_timeout
        return self.trainer_generate_timeout

    @property
    def trainer_effective_base_url(self) -> str:
        return (self.trainer_base_url or self.deepseek_base_url).rstrip("/")

    @property
    def trainer_model_options(self) -> list[str]:
        """Models the user can pick in the UI (falls back to the single trainer_model)."""
        raw = [m.strip() for m in (self.trainer_models or "").split(",") if m.strip()]
        if raw:
            return raw
        return [self.trainer_model or self.deepseek_model]

    def resolve_trainer_model(self, requested: str | None) -> str:
        """Return a model from the allowed list only (ignore unknown input)."""
        options = self.trainer_model_options
        if requested and requested in options:
            return requested
        return options[0]


@lru_cache
def get_settings() -> Settings:
    return Settings()
