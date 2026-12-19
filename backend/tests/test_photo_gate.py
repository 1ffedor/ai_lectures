"""Tests for the photo-content gate that rejects garbage photos before generation."""

import json

from app.config import Settings
from app.services import simulation


class _FakePostResponse:
    def __init__(self, content: str, status: int = 200):
        self._content = content
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError('http error')

    def json(self):
        return {'choices': [{'message': {'content': self._content}}]}


def _settings(**kw):
    base = dict(
        _env_file=None,
        tokenwave_api_key='test',
        tokenwave_base_url='https://tw.test/v1',
        tokenwave_model='gpt-6.2-sol',
    )
    base.update(kw)
    return Settings(**base)


def test_photo_gate_accepts_a_board(monkeypatch):
    seen = {}

    def fake_post(url, **kwargs):
        seen['url'] = url
        return _FakePostResponse('{"usable": true, "reason": "", "topic": "IRQ"}')

    monkeypatch.setattr(simulation.httpx, 'post', fake_post)
    usable, reason = simulation.photo_has_material(_settings(), b'jpeg')
    assert usable is True and reason == ''
    assert seen['url'].endswith('/chat/completions')


def test_photo_gate_rejects_garbage_with_reason(monkeypatch):
    monkeypatch.setattr(
        simulation.httpx,
        'post',
        lambda url, **kw: _FakePostResponse('{"usable": false, "reason": "шум без текста"}'),
    )
    usable, reason = simulation.photo_has_material(_settings(), b'jpeg')
    assert usable is False
    assert 'шум' in reason


def test_photo_gate_tolerates_json_fences(monkeypatch):
    payload = '```json\n{"usable": false, "reason": "размыто"}\n```'
    monkeypatch.setattr(simulation.httpx, 'post', lambda url, **kw: _FakePostResponse(payload))
    usable, reason = simulation.photo_has_material(_settings(), b'jpeg')
    assert usable is False and 'размыто' in reason


def test_photo_gate_passes_when_provider_unavailable(monkeypatch):
    """A failed check must not block generation; the HTML gate still applies."""
    def boom(*a, **kw):
        raise simulation.httpx.ConnectError('no network')

    monkeypatch.setattr(simulation.httpx, 'post', boom)
    assert simulation.photo_has_material(_settings(), b'jpeg') == (True, '')


def test_photo_gate_passes_without_key():
    assert simulation.photo_has_material(_settings(tokenwave_api_key=''), b'jpeg') == (True, '')


def test_garbage_photo_marks_trainer_error_without_generating(client, monkeypatch):
    """End-to-end: the background generator rejects garbage before writing HTML."""
    import cv2
    import numpy as np
    from app.api import trainer_routes

    called = {'stream': False}

    def fake_stream(settings, jpeg, on_progress=None):
        called['stream'] = True
        return {'title': 'x', 'html': '<html></html>'}

    monkeypatch.setattr(trainer_routes, 'photo_has_material', lambda settings, jpeg: (False, 'стена без записей'))
    monkeypatch.setattr(trainer_routes, 'stream_simulation', fake_stream)

    image = cv2.imencode('.png', np.zeros((40, 40, 3), dtype=np.uint8))[1].tobytes()
    started = client.post('/api/trainer/simulate', files={'file': ('wall.png', image, 'image/png')}).json()
    tid = started['trainer_id']

    import time
    deadline = time.time() + 5
    data = {}
    while time.time() < deadline:
        data = client.get(f'/api/trainer/{tid}/simulation').json()
        if data.get('status') != 'generating':
            break
        time.sleep(0.02)

    assert data['status'] == 'error'
    assert 'нет читаемого' in data['error']
    assert called['stream'] is False, 'the model must not be called for a garbage photo'
