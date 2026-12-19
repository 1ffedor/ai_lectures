def _lecture(client):
    discipline = client.post('/api/disciplines', json={'title': 'Physics'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Dynamics'}).json()
    return lecture


def test_trainer_block_is_created_on_region_and_persists(client):
    lecture = _lecture(client)
    path = f"/api/lectures/{lecture['id']}"
    response = client.post(
        path + '/trainer-blocks',
        json={'page': 0, 'x': 100, 'y': 120, 'w': 220, 'h': 140, 'kind': 'test', 'title': 'Законы Ньютона',
              'image': 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='},
    )
    assert response.status_code == 201
    block = response.json()
    assert block['block_type'] == 'trainer'
    assert (block['x'], block['y'], block['w'], block['h']) == (100, 120, 220, 140)
    assert block['meta']['kind'] == 'test'
    assert block['meta']['trainer_id']

    stored = client.get(path).json()['blocks']
    assert stored[0]['id'] == block['id']
    assert stored[0]['block_type'] == 'trainer'

    # trainer record itself exists and is reachable through the API
    trainer_id = block['meta']['trainer_id']
    assert client.get(f'/api/trainer/{trainer_id}').status_code == 200


    # a freshly created trainer is a draft and is not in the saved list until generation starts
    assert all(t['trainer_id'] != trainer_id for t in client.get('/api/trainer/saved').json())


def test_trainer_block_appears_in_saved_trainers_while_generating(client, monkeypatch):
    import base64
    from app.api import trainer_routes

    def slow_stream(settings, jpeg, on_progress=None):
        import time
        time.sleep(0.3)
        return {'title': 'F = ma', 'html': '<!doctype html><html><body><script>1</script></body></html>'}

    monkeypatch.setattr(trainer_routes, 'stream_simulation', slow_stream)
    lecture = _lecture(client)
    block = client.post(
        f"/api/lectures/{lecture['id']}/trainer-blocks",
        json={'page': 0, 'x': 10, 'y': 10, 'w': 200, 'h': 120, 'kind': 'simulation', 'title': 'F = ma',
              'image': 'data:image/jpeg;base64,' + base64.b64encode(_jpeg()).decode()},
    ).json()
    trainer_id = block['meta']['trainer_id']
    started = client.post(f'/api/trainer/{trainer_id}/simulate')
    assert started.status_code == 200

    listed = client.get(f"/api/trainer/saved?lecture_id={lecture['id']}").json()
    entry = next(t for t in listed if t['trainer_id'] == trainer_id)
    assert entry['status'] == 'generating'

    import time
    deadline = time.time() + 5
    while time.time() < deadline:
        listed = client.get(f"/api/trainer/saved?lecture_id={lecture['id']}").json()
        entry = next(t for t in listed if t['trainer_id'] == trainer_id)
        if entry['status'] == 'ready':
            break
        time.sleep(0.05)
    assert entry['status'] == 'ready'
    assert entry['title'] == 'F = ma'


def test_trainer_block_can_attach_existing_trainer_and_be_deleted(client):
    lecture = _lecture(client)
    path = f"/api/lectures/{lecture['id']}"
    discipline = client.post('/api/disciplines', json={'title': 'Physics'}).json()
    trainer = client.post(
        '/api/trainer/analyze',
        files={'file': ('board.jpg', _jpeg(), 'image/jpeg')},
        data={'lecture_id': lecture['id']},
    )
    assert trainer.status_code == 200
    trainer_id = trainer.json()['trainer_id']

    created = client.post(path + '/trainer-blocks', json={'page': 0, 'x': 5, 'y': 5, 'w': 100, 'h': 80, 'trainer_id': trainer_id})
    assert created.status_code == 201
    block = created.json()
    assert block['meta']['trainer_id'] == trainer_id

    moved = client.patch(f"/api/blocks/{block['id']}", json={'x': 50, 'y': 70, 'w': 150, 'h': 120})
    assert moved.status_code == 200
    assert (moved.json()['x'], moved.json()['y'], moved.json()['w'], moved.json()['h']) == (50, 70, 150, 120)

    assert client.delete(f"/api/blocks/{block['id']}").status_code == 204
    assert client.get(path).json()['blocks'] == []


def test_block_image_endpoint(client):
    lecture = _lecture(client)
    preview = client.post(
        f"/api/lectures/{lecture['id']}/scan/preview",
        files={'file': ('board.jpg', _jpeg(), 'image/jpeg')},
    )
    assert preview.status_code == 200
    plan = preview.json()['plan']
    for item in plan:
        item['action'] = 'add' if item.get('new') else 'keep'
    applied = client.post(f"/api/lectures/{lecture['id']}/scan/apply", json={'scan_id': preview.json()['scan_id'], 'plan': plan})
    blocks = applied.json()['blocks']
    assert blocks, 'scan should produce at least one block'

    response = client.get(f"/api/blocks/{blocks[0]['id']}/image")
    assert response.status_code == 200
    assert response.headers['content-type'] == 'image/png'
    assert response.content[:8] == b'\x89PNG\r\n\x1a\n'
    assert client.get('/api/blocks/missing/image').status_code == 404

    # a block without a handwriting image (trainer widget) has nothing to crop
    widget = client.post(f"/api/lectures/{lecture['id']}/trainer-blocks", json={'page': 0, 'x': 0, 'y': 0, 'w': 100, 'h': 100, 'title': 'T'}).json()
    assert client.get(f"/api/blocks/{widget['id']}/image").status_code == 404


def test_trainer_block_validation(client):
    lecture = _lecture(client)
    path = f"/api/lectures/{lecture['id']}"
    bad_page = client.post(path + '/trainer-blocks', json={'page': 3, 'x': 0, 'y': 0, 'w': 100, 'h': 100})
    assert bad_page.status_code == 400
    out_of_sheet = client.post(path + '/trainer-blocks', json={'page': 0, 'x': 700, 'y': 0, 'w': 200, 'h': 100})
    assert out_of_sheet.status_code == 400
    too_small = client.post(path + '/trainer-blocks', json={'page': 0, 'x': 0, 'y': 0, 'w': 4, 'h': 4})
    assert too_small.status_code == 422
    missing_trainer = client.post(path + '/trainer-blocks', json={'page': 0, 'x': 0, 'y': 0, 'w': 100, 'h': 100, 'trainer_id': 'nope'})
    assert missing_trainer.status_code == 404


def _jpeg() -> bytes:
    import cv2
    import numpy as np

    image = np.full((64, 64, 3), 255, dtype='uint8')
    cv2.rectangle(image, (10, 10), (50, 50), (0, 0, 0), 2)
    ok, buf = cv2.imencode('.jpg', image)
    assert ok
    return buf.tobytes()
