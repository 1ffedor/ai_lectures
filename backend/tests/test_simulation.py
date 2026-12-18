from app.api import trainer_routes


def test_simulation_from_photo(client, monkeypatch):
    import cv2
    import numpy as np
    html = '<!doctype html><html><head><title>IRQ</title></head><body><script>let state=0</script></body></html>'
    monkeypatch.setattr(trainer_routes, 'generate_simulation', lambda settings, jpeg: {'title': 'IRQ', 'html': html})
    image = cv2.imencode('.png', np.zeros((50, 50, 3), dtype=np.uint8))[1].tobytes()
    response = client.post('/api/trainer/simulate', files={'file': ('board.png', image, 'image/png')})
    assert response.status_code == 200
    result = response.json()
    assert result['html'] == html
    assert client.get('/api/trainer/' + result['trainer_id'] + '/simulation').json() == result
    saved = client.get('/api/trainer/saved').json()
    assert saved[0]['trainer_id'] == result['trainer_id']
    assert 'html' not in saved[0]


def test_saved_trainers_include_only_completed_apps_and_filter_by_lecture(client, temp_db):
    from app.models import Trainer
    discipline = client.post('/api/disciplines', json={'title': 'Test'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'IRQ'}).json()
    _, sessionmaker = temp_db
    with sessionmaker() as db:
        legacy = Trainer(lecture_id=lecture['id'], status='ready', topic='IRQ legacy', source='llm',
                         config={'title': 'IRQ legacy', 'html': '<button>IRQ</button>', 'css': '', 'javascript': 'let n=0;'})
        draft = Trainer(lecture_id=lecture['id'], status='draft', topic='Draft', config={})
        global_app = Trainer(status='ready', topic='Global', source='tokenwave', config={'title': 'Global', 'html': '<html></html>'})
        db.add_all([legacy, draft, global_app])
        db.commit()
        legacy_id = legacy.id
    assert len(client.get('/api/trainer/saved').json()) == 2
    filtered = client.get('/api/trainer/saved', params={'lecture_id': lecture['id']}).json()
    assert [t['trainer_id'] for t in filtered] == [legacy_id]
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
