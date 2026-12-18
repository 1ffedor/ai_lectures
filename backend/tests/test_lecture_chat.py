import base64
import io

import httpx
from PIL import Image

from app.config import get_settings
from app.services import lecture_chat


def test_chat_sends_selected_image_and_history(client, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, 'deepseek_api_key', 'test-key')
    captured = {}

    def fake_post(url, **kwargs):
        captured.update(kwargs)
        return httpx.Response(200, request=httpx.Request('POST', url), json={'choices': [{'message': {'content': 'Регистр AL содержит байт.'}}]})

    monkeypatch.setattr(lecture_chat.httpx, 'post', fake_post)
    discipline = client.post('/api/disciplines', json={'title': 'Архитектура'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'IRQ'}).json()
    region = io.BytesIO()
    Image.new('RGB', (100, 100), 'white').save(region, 'PNG')
    uri = 'data:image/png;base64,' + base64.b64encode(region.getvalue()).decode()
    response = client.post(f"/api/lectures/{lecture['id']}/chat", json={
        'question': 'Что такое AL?', 'page': 0, 'image': uri,
        'history': [{'role': 'user', 'content': 'Что такое IRQ?'}],
    })
    assert response.status_code == 200
    assert response.json()['answer'] == 'Регистр AL содержит байт.'
    assert captured['json']['model'] == 'deepseek-flash'
    assert captured['json']['messages'][1]['content'] == 'Что такое IRQ?'
    content = captured['json']['messages'][-1]['content']
    assert content[-1]['image_url']['url'].startswith('data:image/jpeg;base64,')
    assert 'test-key' not in response.text


def test_chat_rejects_invalid_image(client, monkeypatch):
    monkeypatch.setattr(get_settings(), 'deepseek_api_key', 'test-key')
    discipline = client.post('/api/disciplines', json={'title': 'Test'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Notes'}).json()
    response = client.post(f"/api/lectures/{lecture['id']}/chat", json={'question': 'Что здесь?', 'image': 'invalid'})
    assert response.status_code == 400
