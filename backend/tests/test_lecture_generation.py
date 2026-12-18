import httpx

from app.config import Settings
from app.services.lecture_generation import generate_sections, render_sections


def test_photo_to_readable_lecture(monkeypatch):
    def post(url, **kwargs):
        assert url.endswith('/chat/completions')
        assert kwargs['json']['model'] == 'gpt-6.2-sol'
        assert kwargs['json']['reasoning_effort'] == 'medium'
        assert kwargs['json']['messages'][0]['content'][1]['type'] == 'image_url'
        return httpx.Response(200, request=httpx.Request('POST', url), json={'choices': [{'message': {
            'content': '{"sections":[{"title":"IRQ 1","content":"sti\\n[Обработка 40 мс]\\niret"}]}'
        }}]})

    monkeypatch.setattr(httpx, 'post', post)
    settings = Settings(_env_file=None, tokenwave_api_key='test')
    blocks = render_sections(generate_sections(settings, b'image'))
    assert len(blocks) == 1
    assert blocks[0]['png'].startswith(b'\x89PNG')
    assert 'Обработка 40 мс' in blocks[0]['ocr_text']
