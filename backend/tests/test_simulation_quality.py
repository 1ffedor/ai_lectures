"""Tests for the trainer quality gate (no real LLM calls)."""

import pytest

from app.config import Settings
from app.services import simulation
from app.services.simulation_quality import (
    SimulationQualityError,
    html_quality_issues,
    validate_simulation_html,
)
from tests.test_simulation_stream import _sse, _FakeStreamResponse, _good_html


def test_good_app_has_no_issues():
    assert html_quality_issues(_good_html('IRQ')) == []


def test_tiny_stub_is_rejected():
    html = '<!doctype html><html><head><title>T</title></head><body><script>let s=0</script></body></html>'
    issues = html_quality_issues(html)
    assert issues, 'a stub app must not pass the quality gate'
    with pytest.raises(SimulationQualityError):
        validate_simulation_html(html)


def test_click_counter_only_is_rejected():
    html = (
        '<!doctype html><html><head><title>Демо</title></head><body>'
        '<h1>Тренажёр</h1><button onclick="n++">+1</button><p id="c">0</p>'
        '<script>let n=0;document.querySelector("button").addEventListener("click",()=>n++);</script>'
        '</body></html>'
    )
    issues = html_quality_issues(html)
    assert any('примитивна' in i for i in issues)


def test_quiz_is_rejected_as_not_a_model():
    html = _good_html('Тест').replace(
        '<body>', '<body><form><input type="radio" name="q" value="a"><input type="radio" name="q" value="b"></form>'
    )
    issues = html_quality_issues(html)
    assert any('тест' in i for i in issues)


def test_placeholders_are_rejected():
    html = _good_html('T').replace('<body>', '<body><p>TODO: дописать</p>')
    issues = html_quality_issues(html)
    assert any('заглушк' in i for i in issues)


def test_empty_answer_is_rejected():
    assert html_quality_issues('') and html_quality_issues('   ')


def _with_style(html: str, css: str) -> str:
    return html.replace('<head>', '<head><style>' + css + '</style>')


def test_light_text_without_dark_background_is_rejected():
    html = _with_style(_good_html('T'), 'body { color: #ffffff; background: #ffffff; }')
    assert any('неконтрастный' in i for i in html_quality_issues(html))


def test_dark_theme_with_light_text_is_allowed():
    css = ':root { --bg: #0f172a; --ink: #e5e7eb; } body { background: var(--bg); color: var(--ink); }'
    assert html_quality_issues(_with_style(_good_html('T'), css)) == []


def test_white_button_text_on_blue_button_is_allowed():
    css = '.go { background: #2a63f6; color: #fff; }'
    assert html_quality_issues(_with_style(_good_html('T'), css)) == []


def test_stream_simulation_rejects_low_quality_app(monkeypatch):
    """A structurally complete but hollow app must not become a ready trainer."""
    stub = '<!doctype html><html><head><title>T</title></head><body><script>1</script></body></html>'
    monkeypatch.setattr(
        simulation.httpx, 'stream', lambda method, url, **kw: _FakeStreamResponse(_sse(stub))
    )
    with pytest.raises(RuntimeError, match='проверку качества'):
        simulation.stream_simulation(_settings(), b'jpeg')


def test_stream_simulation_handles_no_material_sentinel(monkeypatch):
    """The model may answer NO_MATERIAL for an unusable photo."""
    monkeypatch.setattr(
        simulation.httpx, 'stream', lambda method, url, **kw: _FakeStreamResponse(_sse('NO_MATERIAL'))
    )
    with pytest.raises(RuntimeError, match='нет читаемого'):
        simulation.stream_simulation(_settings(), b'jpeg')


def _settings(**kw):
    return Settings(
        _env_file=None,
        tokenwave_api_key='test',
        tokenwave_base_url='https://tw.test/v1',
        tokenwave_model='gpt-6.2-sol',
        **kw,
    )
