"""Generate autonomous educational HTML simulations from lecture photos."""

import base64
import json
import re
from collections.abc import Callable

import httpx

from app.config import Settings

ProgressCallback = Callable[[str, int], None]


def _stage_for(html: str) -> str:
    """Human-readable stage of the streaming HTML, for the progress log."""
    if re.search(r'</script\s*>', html, re.I):
        return 'Готово: HTML и скрипты получены'
    if re.search(r'<script\b', html, re.I):
        return 'Пишем логику (JavaScript)…'
    if re.search(r'</style\s*>', html, re.I):
        return 'Пишем разметку (HTML)…'
    if re.search(r'<style\b', html, re.I):
        return 'Пишем стили (CSS)…'
    if re.search(r'<body\b', html, re.I):
        return 'Пишем разметку (HTML)…'
    if re.search(r'<head\b', html, re.I):
        return 'Пишем заголовок и стили…'
    return 'Модель отвечает…'


SYSTEM_PROMPT = """
Ты получаешь фотографию учебного материала. Верни только полный исходный код
одного работающего HTML5 мини-приложения на русском языке. Не используй тесты,
вопросы, викторины, карточки, опросы или текстовые уроки. Отрази все читаемые
элементы доски, исходные значения, формулы, команды и схемы. Преврати тему в
симуляцию, песочницу, виртуальное устройство, алгоритм или лабораторию.
Обязательны State (состояние), Engine (реальные вычисления/алгоритм), Renderer,
Controls, Events, Reset. Действия пользователя реально изменяют состояние,
результат вычисляется логикой и немедленно отображается. Для процессора реализуй
регистры, ввод и исполнение команд, обработку событий, пошаговый режим и визуальную
схему. Для графиков вычисляй координаты по данным, для формул дай ввод переменных.
Проверь достижимость состояний: сразу после Reset пользователь должен суметь
запустить любой сценарий. Если запуск зависит от флага, добавь отдельное управление
флагом и разумное исходное значение. Времена обработки и задержки с доски должны
влиять на моделируемое время, а не оставаться только подписями. Перед ответом
мысленно прогони каждый основной сценарий от Reset до завершения.
Если есть несколько связанных элементов, включи их все в одну модель. Нечитаемые
условия помечай как предположения; не выдавай их за факты. Сделай понятный интерфейс,
адаптивный для мобильных устройств, с доступными кнопками и сенсорным управлением.
Визуальный стиль: акцентный синий #2a63f6, цвет текста #1a1a1f, светлый фон
#fcfcfc или #f6f6f6, тёмные панели #2b2b31, границы #cfdfff, чистая типографика.
HTML, CSS и Vanilla JS должны быть в одном файле, SVG/Canvas допустимы. Никаких
внешних зависимостей, сетевых запросов, API, системных ресурсов, localStorage,
cookie, внешних ссылок, iframe или доступа к родительскому окну. Никаких TODO,
заглушек или заранее записанных ответов. Укажи осмысленный title и viewport.
Верни только HTML, начиная с <!doctype html>, с закрывающим </html>.
"""


def strip_code_fence(html: str) -> str:
    """Drop a surrounding ```html ... ``` markdown fence, if the model sent one."""
    return re.sub(r'^```(?:html)?\s*|\s*```$', '', html.strip(), flags=re.I)


def _strip_leading_fence(html: str) -> str:
    """Drop a leading ```html fence (and any indentation before it)."""
    return re.sub(r'^\s*```(?:html)?[ \t]*\r?\n?', '', html, flags=re.I)


def _title(html: str) -> str:
    match = re.search(r'<title\b[^>]*>(.*?)</title>', html, re.I | re.S)
    title = match.group(1).strip() if match else ''
    return title or 'Интерактивная модель'


def _iter_sse_lines(response: httpx.Response):
    for line in response.iter_lines():
        if line.startswith('data:'):
            yield line[5:].strip()


def stream_simulation(
    settings: Settings,
    jpeg: bytes,
    on_progress: ProgressCallback | None = None,
) -> dict:
    """Ask the vision model for the app and stream the answer as it is written.

    The model is told to produce a single HTML file, so the first content delta
    already looks like markdown/HTML. We strip a leading fence as soon as it is
    visible, and forward the growing HTML text to ``on_progress(html, chars)``
    so the API can persist a partial draft that the UI can preview.
    """
    if not settings.tokenwave_api_key:
        raise RuntimeError('Не настроен ключ TokenWave')

    raw = ''
    # Whether the model opened its answer with a ```html fence. We strip it
    # from the live preview; the closing fence is dropped at the end only.
    fence = None
    pending_prefix = ''
    try:
        with httpx.stream(
            'POST',
            settings.tokenwave_base_url.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.tokenwave_api_key},
            json={
                'model': settings.tokenwave_model,
                'stream': True,
                'reasoning_effort': settings.tokenwave_simulation_effort,
                'messages': [
                    {'role': 'system', 'content': SYSTEM_PROMPT},
                    {'role': 'user', 'content': [
                        {'type': 'text', 'text': 'Создай интерактивную программную модель по всем элементам этой доски.'},
                        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(jpeg).decode()}},
                    ]},
                ],
            },
            timeout=settings.tokenwave_simulation_timeout,
        ) as response:
            response.raise_for_status()
            for data in _iter_sse_lines(response):
                if data == '[DONE]':
                    break
                try:
                    payload = json.loads(data)
                except ValueError:
                    continue
                choices = payload.get('choices') or []
                if not choices:
                    continue
                delta = choices[0].get('delta') or {}
                text = delta.get('content') or ''
                if not text:
                    continue
                raw += text
                if fence is None:
                    # SSE deltas may split the fence across chunks; wait until
                    # the opening looks decided before stripping anything.
                    preview = pending_prefix + text
                    stripped = preview.lstrip()
                    if len(stripped) < 12 and (stripped == '' or stripped.startswith('`')):
                        pending_prefix = preview
                        continue
                    fence = stripped.startswith('```')
                    if fence:
                        preview = _strip_leading_fence(preview)
                    pending_prefix = ''
                    html = preview
                else:
                    html = raw
                    if fence:
                        html = _strip_leading_fence(html) if html.startswith('```') else html
                        html = re.sub(r'\s*```\s*$', '', html, flags=re.I)
                    elif html.startswith('```'):
                        # Mixed: the first chunk was too short to tell.
                        html = re.sub(r'^\s*```(?:html)?[ \t]*\r?\n?', '', html)
                if html and on_progress is not None:
                    on_progress(html, len(html))
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError) as exc:
        raise RuntimeError('Модель не смогла создать полноценное приложение. Попробуйте ещё раз.') from exc

    html = strip_code_fence(raw)
    if (
        not re.search(r'<html\b', html, re.I)
        or not re.search(r'</html\s*>', html, re.I)
        or not re.search(r'<script\b', html, re.I)
    ):
        raise RuntimeError('Модель не смогла создать полноценное приложение. Попробуйте ещё раз.')
    return {'title': _title(html), 'html': html}


def generate_simulation(settings: Settings, jpeg: bytes) -> dict:
    """Non-streaming wrapper kept for tests and callers that expect a signature."""
    return stream_simulation(settings, jpeg)
