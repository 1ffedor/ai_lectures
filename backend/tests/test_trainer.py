import cv2
import numpy as np
import pytest

from app.services.trainer_prompt import (
    build_document,
    normalise_analysis,
    normalise_app,
    parse_json,
)


@pytest.fixture(autouse=True)
def _no_llm(monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "deepseek_api_key", "")
    yield


def _png_bytes() -> bytes:
    img = np.full((600, 800, 3), 245, np.uint8)
    cv2.putText(img, "IRQ -> IRR IMR ISR", (30, 300), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (20, 20, 20), 3)
    return cv2.imencode(".png", img)[1].tobytes()


def test_analyze_answer_get_flow(client, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "deepseek_api_key", "")
    r = client.post(
        "/api/trainer/analyze",
        files={"file": ("board.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["trainer_id"]
    assert data["topic"]
    # no API key -> deterministic fallback
    assert data["source"] == "fallback"

    tid = data["trainer_id"]
    a = client.post(f"/api/trainer/{tid}/answer", json={"answers": {"focus": "прерывания"}})
    assert a.status_code == 200, a.text
    body = a.json()
    assert body["status"] == "ready"
    app = body["app"]
    assert app["html"] and app["javascript"], "fallback must always yield a working app"
    assert "<script>" in body["document"]

    g = client.get(f"/api/trainer/{tid}")
    assert g.status_code == 200
    assert g.json()["app"]["title"]

    att = client.post(f"/api/trainer/{tid}/attempt", json={"score": 3, "total": 5})
    assert att.status_code == 200
    assert att.json()["score"] == 3

    img = client.get(f"/api/files/trainers/{tid}/image")
    assert img.status_code == 200
    assert img.headers["content-type"] == "image/png"


def test_analyze_rejects_garbage(client, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "deepseek_api_key", "")
    r = client.post(
        "/api/trainer/analyze",
        files={"file": ("x.png", b"not an image", "image/png")},
    )
    assert r.status_code == 400


def test_trainer_unknown_id(client):
    assert client.get("/api/trainer/nope").status_code == 404


def test_llm_path_uses_vision_model(monkeypatch, client):
    """With a key + a stubbed HTTP layer, the analyser uses the vision model."""
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "deepseek_api_key", "sk-test")
    monkeypatch.setattr(s, "trainer_model", "deepseek-flash")

    from app.services import trainer as trainer_mod

    captured: dict = {}

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "choices": [
                    {
                        "message": {
                            "content": '{"topic": "Прерывания", "summary": "IRR/IMR/ISR", '
                            '"questions": [{"id": "audience", "question": "Кому?", '
                            '"options": ["экзамен"]}]}'
                        }
                    }
                ]
            }

    class FakeClient:
        def post(self, url, headers=None, json=None, **kwargs):
            captured["url"] = url
            captured["payload"] = json
            return FakeResp()

    monkeypatch.setattr(trainer_mod.httpx, "Client", lambda *a, **k: FakeClient())

    r = client.post(
        "/api/trainer/analyze",
        files={"file": ("board.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source"] == "llm"
    assert body["topic"] == "Прерывания"
    assert body["questions"][0]["id"] == "audience"
    assert captured["payload"]["model"] == "deepseek-flash"
    contents = captured["payload"]["messages"][1]["content"]
    assert any(c.get("type") == "image_url" for c in contents)


def test_normalise_app_requires_html_and_js():
    assert normalise_app({"title": "T"}) is None
    app = normalise_app(
        {
            "title": "Виртуальный МП",
            "description": "d",
            "type": "virtual_device",
            "html": "<div></div>",
            "css": "body{}",
            "javascript": "console.log(1)",
        }
    )
    assert app is not None
    assert app["type"] == "virtual_device"
    assert app["javascript"] == "console.log(1)"


def test_normalise_app_unknown_type_falls_back_to_simulation():
    app = normalise_app(
        {"title": "T", "type": "quiz", "html": "<div/>", "javascript": "1"}
    )
    assert app["type"] == "simulation"


def test_build_document_assembles_self_contained_html():
    doc = build_document(
        {
            "title": "T<&>",
            "html": "<main id='m'></main>",
            "css": "body{color:red}",
            "javascript": "window.x=1",
        }
    )
    assert '<meta charset="utf-8">' in doc
    assert "<style>body{color:red}</style>" in doc
    assert "<main id='m'></main>" in doc
    assert "<script>window.x=1</script>" in doc
    assert "T&lt;&amp;&gt;" in doc  # title escaped


def test_parse_json_handles_markdown_fences():
    raw = '```json\n{"topic": "X"}\n```'
    assert parse_json(raw) == {"topic": "X"}
    assert parse_json("no json here") is None


def test_normalise_analysis_caps_questions():
    res = normalise_analysis(
        {
            "topic": "T",
            "questions": [
                {"id": f"q{i}", "question": "Q?", "options": ["a", "b"]} for i in range(10)
            ],
        }
    )
    assert len(res["questions"]) <= 4
    assert res["topic"] == "T"


def test_analysis_questions_allow_custom():
    res = normalise_analysis(
        {
            "topic": "T",
            "questions": [
                {"id": "a", "question": "Q?", "options": ["x", "y"]},
                {"id": "b", "question": "Q2?", "options": ["x"], "allow_custom": False},
            ],
        }
    )
    assert res["questions"][0]["allow_custom"] is True
    assert res["questions"][1]["allow_custom"] is False


def test_fallback_app_is_self_contained_and_has_reset():
    from app.services.trainer import fallback_app

    app = normalise_app(fallback_app())
    assert app is not None
    assert app["html"].strip() and app["javascript"].strip()
    assert "reset" in app["javascript"].lower() or "сброс" in app["html"].lower()
    doc = build_document(app)
    assert "<script>" in doc and "<style>" in doc


def test_llm_reply_is_logged(tmp_path):
    import json
    from app.config import get_settings
    from app.services.trainer_log import log_llm_reply

    s = get_settings()
    old = s.storage_dir
    s.storage_dir = str(tmp_path)
    try:
        log_llm_reply(s, "generate", raw='{"title": "T"}', parsed={"title": "T"}, source="llm")
        log_llm_reply(s, "generate", raw="not json", parsed=None, source="fallback", error=None)
        path = tmp_path / "logs" / "trainer_llm.jsonl"
        lines = path.read_text(encoding="utf-8").splitlines()
        assert len(lines) == 2
        first = json.loads(lines[0])
        assert first["stage"] == "generate"
        assert first["parsed_ok"] is True
        assert first["source"] == "llm"
        assert first["raw"] == '{"title": "T"}'
        second = json.loads(lines[1])
        assert second["parsed_ok"] is False
        assert second["source"] == "fallback"
    finally:
        s.storage_dir = old


def test_generate_uses_long_timeout(monkeypatch):
    """The app generation request must not use the short analysis timeout."""
    from app.config import get_settings
    from app.services import trainer as trainer_mod

    s = get_settings()
    monkeypatch.setattr(s, "deepseek_api_key", "sk-test")
    monkeypatch.setattr(s, "deepseek_timeout", 60.0)
    monkeypatch.setattr(s, "trainer_generate_timeout", 420.0)

    captured: dict = {}

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "choices": [
                    {
                        "message": {
                            "content": '{"title":"T","type":"simulation",'
                            '"html":"<div/>","css":"","javascript":"1"}'
                        }
                    }
                ]
            }

    class FakeClient:
        def post(self, url, headers=None, json=None, **kwargs):
            captured["timeout"] = kwargs.get("timeout")
            return FakeResp()

    monkeypatch.setattr(trainer_mod.httpx, "Client", lambda *a, **k: FakeClient())

    t = trainer_mod.DeepSeekTrainer(s)
    app, source = t.generate(b"\x89PNG", {"focus": "прерывания"})
    assert source == "llm"
    assert app["title"] == "T"
    assert captured["timeout"] == 420.0


def test_trainer_models_endpoint_and_resolve():
    from app.config import Settings

    s = Settings(trainer_models="deepseek-flash,gpt-6.3-astra,gpt-6.2-sol")
    assert s.trainer_model_options == ["deepseek-flash", "gpt-6.3-astra", "gpt-6.2-sol"]
    assert s.resolve_trainer_model("gpt-6.3-astra") == "gpt-6.3-astra"
    assert s.resolve_trainer_model("unknown") == "deepseek-flash"  # not allowed -> default
    assert s.resolve_trainer_model(None) == "deepseek-flash"


def test_trainer_models_endpoint_returns_list(client):
    r = client.get("/api/trainer/models")
    assert r.status_code == 200
    body = r.json()
    assert body["models"]
    assert body["default"] == body["models"][0]
