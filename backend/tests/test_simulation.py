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
