from app.api import trainer_routes


def _wait_ready(client, trainer_id, timeout=5.0):
    """Poll the trainer until background generation leaves the 'generating' state."""
    import time
    deadline = time.time() + timeout
    while time.time() < deadline:
        data = client.get(f'/api/trainer/{trainer_id}/simulation').json()
        if data.get('status') != 'generating':
            return data
        time.sleep(0.02)
    raise AssertionError('trainer did not finish generating in time')


def test_simulation_from_photo(client, monkeypatch):
    import cv2
    import numpy as np
    html = '<!doctype html><html><head><title>IRQ</title></head><body><script>let state=0</script></body></html>'
    monkeypatch.setattr(trainer_routes, 'stream_simulation', lambda settings, jpeg, on_progress=None: {'title': 'IRQ', 'html': html})
    image = cv2.imencode('.png', np.zeros((50, 50, 3), dtype=np.uint8))[1].tobytes()
    response = client.post('/api/trainer/simulate', files={'file': ('board.png', image, 'image/png')})
    assert response.status_code == 200
    started = response.json()
    # returns immediately with a card in 'generating' state
    assert started['trainer_id']
    assert started['status'] == 'generating'
    assert started['pending'] is True

    result = _wait_ready(client, started['trainer_id'])
    assert result['status'] == 'ready'
    assert result['html'] == html
    assert client.get('/api/trainer/saved').json()[0]['trainer_id'] == started['trainer_id']


def test_trainer_block_simulates_its_region_image(client, monkeypatch):
    import cv2
    import numpy as np
    from app.api import trainer_routes

    html = '<!doctype html><html><head><title>F=ma</title></head><body><script>let x=1</script></body></html>'
    received = {}

    def fake_stream(settings, jpeg, on_progress=None):
        received['bytes'] = len(jpeg)
        return {'title': 'F=ma', 'html': html}

    monkeypatch.setattr(trainer_routes, 'stream_simulation', fake_stream)
    discipline = client.post('/api/disciplines', json={'title': 'Physics'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Dynamics'}).json()
    region = cv2.imencode('.jpg', np.full((64, 64, 3), 255, dtype=np.uint8))[1].tobytes()
    import base64
    block = client.post(
        f"/api/lectures/{lecture['id']}/trainer-blocks",
        json={'page': 0, 'x': 20, 'y': 30, 'w': 200, 'h': 120, 'kind': 'simulation', 'title': 'F = ma',
              'image': 'data:image/jpeg;base64,' + base64.b64encode(region).decode()},
    ).json()
    trainer_id = block['meta']['trainer_id']
    assert client.get(f'/api/trainer/{trainer_id}/simulation').status_code == 404

    started = client.post(f'/api/trainer/{trainer_id}/simulate')
    assert started.status_code == 200
    assert started.json()['pending'] is True
    result = _wait_ready(client, trainer_id)
    assert result['status'] == 'ready'
    assert result['html'] == html
    assert received['bytes'] > 0

    # a ready trainer is not regenerated on repeated calls
    again = client.post(f'/api/trainer/{trainer_id}/simulate').json()
    assert again['status'] == 'ready' and again['pending'] is False


def test_simulate_existing_trainer_errors(client):
    assert client.post('/api/trainer/missing/simulate').status_code == 404
    discipline = client.post('/api/disciplines', json={'title': 'Physics'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Dynamics'}).json()
    block = client.post(
        f"/api/lectures/{lecture['id']}/trainer-blocks",
        json={'page': 0, 'x': 20, 'y': 30, 'w': 200, 'h': 120, 'title': 'No image'},
    ).json()
    # a block without a region image and without a trainer has nothing to generate from
    assert block['meta'].get('trainer_id') is None
    assert client.post('/api/trainer/nope/simulate').status_code == 404


def test_simulation_records_error_status(client, monkeypatch):
    import cv2
    import numpy as np
    from app.api import trainer_routes

    def boom(settings, jpeg, on_progress=None):
        raise RuntimeError('model failed')

    monkeypatch.setattr(trainer_routes, 'stream_simulation', boom)
    image = cv2.imencode('.png', np.zeros((50, 50, 3), dtype=np.uint8))[1].tobytes()
    started = client.post('/api/trainer/simulate', files={'file': ('board.png', image, 'image/png')}).json()
    result = _wait_ready(client, started['trainer_id'])
    assert result['status'] == 'error'
    assert result['error'] == 'model failed'


def test_simulation_streams_partial_draft_while_generating(client, monkeypatch, temp_db):
    """The background generator gets a progress callback and its partial HTML
    becomes visible through the polling endpoint before the app is finished."""
    import cv2
    import numpy as np
    import time

    seen = {}

    def fake_stream(settings, jpeg, on_progress=None):
        assert on_progress is not None
        on_progress('<!doctype html><html><head><title>Draft</title></head><body><p>строк', 60)
        seen['draft'] = True
        time.sleep(0.3)
        html = '<!doctype html><html><head><title>IRQ</title></head><body><script>let state=0</script></body></html>'
        on_progress(html, len(html))
        return {'title': 'IRQ', 'html': html}

    monkeypatch.setattr(trainer_routes, 'stream_simulation', fake_stream)
    image = cv2.imencode('.png', np.zeros((50, 50, 3), dtype=np.uint8))[1].tobytes()
    started = client.post('/api/trainer/simulate', files={'file': ('board.png', image, 'image/png')}).json()
    tid = started['trainer_id']

    deadline = time.time() + 5
    draft_seen = None
    while time.time() < deadline:
        data = client.get(f'/api/trainer/{tid}/simulation').json()
        if data.get('status') == 'generating' and 'строк' in (data.get('draft_html') or ''):
            draft_seen = data
            break
        if data.get('status') != 'generating':
            break
        time.sleep(0.01)
    assert draft_seen is not None, 'partial draft was never exposed while generating'
    assert draft_seen['draft_chars'] >= 50

    result = _wait_ready(client, tid)
    assert result['status'] == 'ready'
    assert result['html'].endswith('</html>')


def test_simulation_sse_events_stream_progress_and_done(client, monkeypatch):
    """GET /api/trainer/{id}/events emits progress lines and a final ready event."""
    import cv2
    import numpy as np
    import json
    import time

    html = '<!doctype html><html><head><title>IRQ</title></head><body><script>let s=0</script></body></html>'

    def fake_stream(settings, jpeg, on_progress=None):
        on_progress('<!doctype html><html><head><title>IRQ</title></head><body>', 60)
        import time as _t
        _t.sleep(1.2)
        on_progress(html, len(html))
        return {'title': 'IRQ', 'html': html}

    monkeypatch.setattr(trainer_routes, 'stream_simulation', fake_stream)
    image = cv2.imencode('.png', np.zeros((50, 50, 3), dtype=np.uint8))[1].tobytes()
    tid = client.post('/api/trainer/simulate', files={'file': ('board.png', image, 'image/png')}).json()['trainer_id']

    # SSE endpoint should stream a JSON payload per event and finish with ready.
    events = []
    with client.stream('GET', f'/api/trainer/{tid}/events') as resp:
        assert resp.status_code == 200
        assert 'text/event-stream' in resp.headers.get('content-type', '')
        for line in resp.iter_lines():
            if not line.startswith('data:'):
                continue
            payload = json.loads(line[5:].strip())
            events.append(payload)
            if payload.get('status') == 'ready':
                break
    assert events, 'no SSE events received'
    assert any(e.get('chars') or e.get('events') for e in events), 'progress was never streamed'
    final = events[-1]
    assert final['status'] == 'ready'
    assert final['html'] == html
    assert final['title'] == 'IRQ'
    assert any(e.get('stage') == 'Готово' for e in final.get('events', []))


def test_saved_trainers_include_only_completed_apps_and_filter_by_lecture(client, temp_db):
    from app.models import Trainer
    discipline = client.post('/api/disciplines', json={'title': 'Test'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'IRQ'}).json()
    _, sessionmaker = temp_db
    with sessionmaker() as db:
        legacy = Trainer(lecture_id=lecture['id'], status='ready', topic='IRQ legacy', source='llm',
                         config={'title': 'IRQ legacy', 'html': '<button>IRQ</button>', 'css': '', 'javascript': 'let n=0;'})
        draft = Trainer(lecture_id=lecture['id'], status='draft', topic='Draft', config={})
        generating = Trainer(lecture_id=lecture['id'], status='generating', topic='WIP', config={})
        global_app = Trainer(status='ready', topic='Global', source='tokenwave', config={'title': 'Global', 'html': '<html></html>'})
        db.add_all([legacy, draft, generating, global_app])
        db.commit()
        legacy_id, generating_id = legacy.id, generating.id
    assert len(client.get('/api/trainer/saved').json()) == 3
    filtered = client.get('/api/trainer/saved', params={'lecture_id': lecture['id']}).json()
    ids = [t['trainer_id'] for t in filtered]
    assert legacy_id in ids and generating_id in ids
    # draft trainers are not shown as cards; generating ones are
    by_id = {t['trainer_id']: t for t in filtered}
    assert by_id[generating_id]['status'] == 'generating'
    assert by_id[legacy_id]['status'] == 'ready'
    reopened = client.get(f'/api/trainer/{legacy_id}/simulation').json()
    assert '<button>IRQ</button>' in reopened['html']
    assert '<script>let n=0;</script>' in reopened['html']


def test_delete_saved_trainer_removes_only_that_trainer(client, temp_db):
    from app.models import Trainer, TrainerAttempt
    _, sessionmaker = temp_db
    with sessionmaker() as db:
        first = Trainer(status='ready', topic='First', config={'title': 'First', 'html': '<html></html>'})
        second = Trainer(status='ready', topic='Second', config={'title': 'Second', 'html': '<html></html>'})
        db.add_all([first, second])
        db.flush()
        db.add(TrainerAttempt(trainer_id=first.id, score=1, total=1))
        db.commit()
        first_id, second_id = first.id, second.id
    assert client.delete('/api/trainer/' + first_id).status_code == 204
    assert client.get('/api/trainer/' + first_id + '/simulation').status_code == 404
    assert [t['trainer_id'] for t in client.get('/api/trainer/saved').json()] == [second_id]
    with sessionmaker() as db:
        assert db.query(TrainerAttempt).filter_by(trainer_id=first_id).count() == 0
