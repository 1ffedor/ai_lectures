"""Generate and render a readable lecture directly from a board photograph."""

import base64
import io
import json
import re
import textwrap
from pathlib import Path

import httpx
from PIL import Image, ImageDraw, ImageFont

from app.config import Settings


def recognize_board(settings: Settings, jpeg: bytes) -> dict:
    """Describe the full board and locate its actual written material for scanning."""
    image = base64.b64encode(jpeg).decode()
    prompt = (
        'Распознай учебную доску или страницу тетради целиком. Сохрани в тексте все подписи, числа, '
        'формулы, заголовки и связи схем для поиска и синхронизации, не исправляй и не дополняй материал. '
        'Определи один прямоугольник, охватывающий ВСЕ записи, схемы, стрелки и графики с запасом. '
        'Не включай стену, мебель и внешнюю раму. Координаты bbox [x1,y1,x2,y2] нормализованы '
        'от 0 до 1000 по ширине и высоте фотографии, с началом в левом верхнем углу. '
        'Ответ строго JSON: {"bbox":[0,0,1000,1000],"text":"весь распознанный материал"}. '
        'Если границы не уверенны, оставь весь снимок. Не обрезай ни одной части записи.'
    )
    try:
        response = httpx.post(
            settings.tokenwave_base_url.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.tokenwave_api_key},
            json={'model': settings.tokenwave_model, 'reasoning_effort': settings.tokenwave_reasoning_effort,
                  'messages': [{'role': 'user', 'content': [
                      {'type': 'text', 'text': prompt},
                      {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + image}},
                  ]}]}, timeout=150,
        )
        response.raise_for_status()
        raw = response.json()['choices'][0]['message']['content'].strip()
        result = json.loads(re.sub(r'^```(?:json)?\s*|\s*```$', '', raw))
        return result if isinstance(result, dict) else {}
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError):
        # A visual facsimile is still useful if the OCR service is unavailable.
        return {}


def generate_sections(settings: Settings, jpeg: bytes) -> list[dict]:
    prompt = (
        "Перенеси материал с фотографии учебной доски в аккуратный электронный конспект на русском. "
        "Сохрани исходные формулы, числа, код и логические связи. Не добавляй выдуманные факты. "
        "Нечитаемое помечай [неразборчиво]. Схемы передавай текстовой структурой с Unicode-стрелками, "
        "сохрани подписи и направления связей. Графики описывай через оси, подписи и явно видимые значения. "
        "Раздели материал на законченные смысловые блоки в естественном порядке. "
        'Ответ строго JSON: {"sections":[{"title":"Заголовок","content":"Строки текста или кода"}]}. '
        "Используй переносы строк, отдельные важные элементы записывай в квадратных скобках."
    )
    image = base64.b64encode(jpeg).decode()
    try:
        response = httpx.post(
            settings.tokenwave_base_url.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.tokenwave_api_key},
            json={
                'model': settings.tokenwave_model,
                'reasoning_effort': settings.tokenwave_reasoning_effort,
                'messages': [{'role': 'user', 'content': [
                    {'type': 'text', 'text': prompt},
                    {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + image}},
                ]}],
            },
            timeout=150,
        )
        response.raise_for_status()
        raw = response.json()['choices'][0]['message']['content'].strip()
        raw = re.sub(r'^```(?:json)?\s*|\s*```$', '', raw)
        sections = json.loads(raw)['sections']
        if not isinstance(sections, list) or not sections:
            raise ValueError('empty sections')
        result = [{'title': str(s['title']), 'content': str(s['content'])} for s in sections if s.get('content')]
        if not result:
            raise ValueError('empty content')
        return result
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError) as exc:
        raise RuntimeError('TokenWave не смог сформировать конспект. Попробуйте ещё раз.') from exc


def _font(name: str, size: int):
    candidates = [Path('C:/Windows/Fonts') / name, Path('/usr/share/fonts/truetype/dejavu') / ('DejaVuSansMono.ttf' if name == 'consola.ttf' else 'DejaVuSans-Bold.ttf')]
    for candidate in candidates:
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def render_sections(sections: list[dict]) -> list[dict]:
    title_font = _font('segoeuib.ttf', 34)
    body_font = _font('consola.ttf', 29)
    width = 1000
    blocks = []
    y = 0
    for section in sections:
        lines = [line for original in section['content'].splitlines() for line in (textwrap.wrap(original, width=52, replace_whitespace=False, drop_whitespace=False) or [''])]
        for start in range(0, len(lines), 20):
            chunk = lines[start:start + 20]
            title = section['title'] + (' · продолжение' if start else '')
            title_lines = textwrap.wrap(title, width=42) or ['Конспект']
            header_h = 40 * len(title_lines) + 32
            height = header_h + 42 * len(chunk) + 35
            card = Image.new('RGB', (width, height), '#ffffff')
            draw = ImageDraw.Draw(card)
            draw.rounded_rectangle((1, 1, width - 2, height - 2), 22, fill='#ffffff', outline='#dbe3ee', width=3)
            draw.rectangle((0, 0, 9, height), fill='#2a63f6')
            for index, line in enumerate(title_lines):
                draw.text((34, 15 + index * 40), line, font=title_font, fill='#1a1a1f')
            draw.line((34, header_h - 8, width - 34, header_h - 8), fill='#e1e7f0', width=2)
            for index, line in enumerate(chunk):
                top = header_h + index * 42
                if line.strip().startswith('[') and line.strip().endswith(']'):
                    draw.rounded_rectangle((27, top, width - 27, top + 39), 8, fill='#eef3ff')
                draw.text((40, top + 3), line, font=body_font, fill='#1a1a1f')
            buffer = io.BytesIO()
            card.save(buffer, format='PNG')
            text = title + '\n' + '\n'.join(chunk)
            blocks.append({'x': 0.0, 'y': float(y), 'w': float(width), 'h': float(height),
                           'png': buffer.getvalue(), 'type': 'generated', 'ocr_text': text, 'semantic': text})
            y += height + 24
    return blocks
