import cv2
import numpy as np
import pytest

from app.services.trainer_prompt import normalise_analysis, normalise_config, parse_json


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
    a = client.post(f"/api/trainer/{tid}/answer", json={"answers": {"format": "викторина"}})
    assert a.status_code == 200, a.text
    body = a.json()
    assert body["status"] == "ready"
    assert body["config"]["widgets"], "fallback must always yield widgets"

    g = client.get(f"/api/trainer/{tid}")
    assert g.status_code == 200
    assert g.json()["config"]["title"]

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


def test_normalise_config_drops_bad_widgets():
    cfg = normalise_config(
        {
            "title": "T",
            "widgets": [
                {"type": "quiz", "questions": [{"question": "Q?", "options": ["a", "b"], "correct": 1}]},
                {"type": "unknown", "foo": 1},
                {"type": "match", "pairs": [{"left": "a", "right": "b"}]},  # too few -> dropped
                {"type": "cards", "cards": [{"front": "F", "back": "B"}]},
            ],
        }
    )
    assert [w["type"] for w in cfg["widgets"]] == ["quiz", "cards"]
    assert cfg["widgets"][0]["questions"][0]["correct"] == 1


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


def test_normalise_diagram_drops_bad_edges_and_orders_first():
    cfg = normalise_config(
        {
            "title": "T",
            "widgets": [
                {"type": "quiz", "questions": [{"question": "Q?", "options": ["a", "b"], "correct": 0}]},
                {
                    "type": "diagram",
                    "title": "Схема",
                    "nodes": [
                        {"id": "irr", "label": "IRR", "detail": "Регистр запросов", "group": "controller"},
                        {"id": "cpu", "label": "МП i8086"},
                    ],
                    "edges": [
                        {"from": "irr", "to": "cpu", "label": "INT"},
                        {"from": "irr", "to": "ghost"},  # unknown node -> dropped
                        {"from": "cpu", "to": "cpu"},  # self loop -> dropped
                    ],
                },
            ],
        }
    )
    assert cfg["widgets"][0]["type"] == "diagram", "diagram must come first"
    d = cfg["widgets"][0]
    assert len(d["nodes"]) == 2
    assert len(d["edges"]) == 1
    assert d["edges"][0]["from"] == "irr" and d["edges"][0]["to"] == "cpu"


def test_diagram_needs_at_least_two_nodes():
    cfg = normalise_config({"title": "T", "widgets": [{"type": "diagram", "nodes": [{"id": "a", "label": "A"}]}]})
    assert cfg["widgets"] == []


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


def test_fallback_config_has_diagram():
    from app.services.trainer import fallback_config

    cfg = normalise_config(fallback_config())
    assert cfg["widgets"][0]["type"] == "diagram"
    assert len(cfg["widgets"][0]["nodes"]) >= 2
