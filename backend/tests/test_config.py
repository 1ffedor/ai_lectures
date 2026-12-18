from app.config import Settings


def test_defaults(monkeypatch):
    monkeypatch.delenv("APP_ENV", raising=False)
    s = Settings(_env_file=None)
    assert s.app_env == "development"
    assert s.database_url.startswith("sqlite:///")
    assert s.deepseek_model == "deepseek-chat"


def test_cors_origins_parsed():
    s = Settings(_env_file=None, frontend_origins="http://a, http://b ")
    assert s.cors_origins == ["http://a", "http://b"]
