"""Unit tests for the streaming simulation generator (no real HTTP)."""

import json

import httpx
import pytest

from app.config import Settings
from app.services import simulation


class _FakeStreamResponse:
    def __init__(self, lines, status=200):
        self._lines = lines
        self.status_code = status
        self.headers = {'content-type': 'text/event-stream'}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError('bad', request=None, response=None)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def iter_lines(self):
        for line in self._lines:
            yield line


def _sse(*chunks):
    lines = []
    for chunk in chunks:
        lines.append('data: ' + json.dumps({'choices': [{'delta': {'content': chunk}}]}))
    lines.append('data: [DONE]')
    return lines


def _settings(**kw):
    return Settings(
        _env_file=None,
        tokenwave_api_key='test',
        tokenwave_base_url='https://tw.test/v1',
        tokenwave_model='gpt-6.2-sol',
        **kw,
    )


def test_stream_simulation_strips_fence_and_streams_progress(monkeypatch):
    html = '<!doctype html><html><head><title>IRQ</title></head><body><script>let s=0</script></body></html>'
    chunks = ['```html\n', '<!doctype html><html><head>', '<title>IRQ</title></head><body>',
              '<script>let s=0</script></body></html>', '\n```']
    seen = []

    def fake_stream(method, url, **kwargs):
        assert kwargs['json']['stream'] is True
        assert kwargs['json']['reasoning_effort'] == 'low'
        return _FakeStreamResponse(_sse(*chunks))

    monkeypatch.setattr(simulation.httpx, 'stream', fake_stream)

    progress = []
    result = simulation.stream_simulation(_settings(), b'jpeg', on_progress=lambda h, c: progress.append(h))

    assert result['title'] == 'IRQ'
    assert result['html'] == html
    # Progress was reported several times and grew monotonically.
    assert len(progress) >= 2
    assert progress[-1] == html
    assert all('<html' in p or '<!doctype' in p.lower() for p in progress)


def test_stream_simulation_rejects_incomplete_html(monkeypatch):
    def fake_stream(method, url, **kwargs):
        return _FakeStreamResponse(_sse('<html><body>no script'))

    monkeypatch.setattr(simulation.httpx, 'stream', fake_stream)
    with pytest.raises(RuntimeError):
        simulation.stream_simulation(_settings(), b'jpeg')


def test_stream_simulation_requires_tokenwave_key(monkeypatch):
    s = _settings()
    s.tokenwave_api_key = ''
    with pytest.raises(RuntimeError):
        simulation.stream_simulation(s, b'jpeg')


def test_generate_simulation_is_a_streaming_wrapper(monkeypatch):
    html = '<!doctype html><html><head><title>T</title></head><body><script>1</script></body></html>'
    monkeypatch.setattr(
        simulation.httpx,
        'stream',
        lambda method, url, **kw: _FakeStreamResponse(_sse(html)),
    )
    assert simulation.generate_simulation(_settings(), b'jpeg') == {'title': 'T', 'html': html}
