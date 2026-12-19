"""Generate autonomous educational HTML simulations from lecture photos."""

import base64
import json
import re
from collections.abc import Callable

import httpx

from app.config import Settings
from app.services.simulation_quality import SimulationQualityError, validate_simulation_html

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


PHOTO_CHECK_PROMPT = '''Посмотри на фотографию. По задумке это снимок учебной доски или страницы
с рукописью: лекция, формулы, схемы, таблицы, код, графики, временные диаграммы.

Реши, есть ли на фото реальный читаемый учебный материал.
Ответ «непригодно», если это: пустая или однотонная поверхность, стена, шум,
сильно размытый или тёмный кадр, блик, случайные предметы без записей,
или записей почти не видно и их нельзя прочитать.

Верни ТОЛЬКО JSON: {"usable": true/false, "reason": "коротко по-русски, если false", "topic": "краткая тема если true"}'''

NO_MATERIAL = 'NO_MATERIAL'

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
Тема по умолчанию светлая, с высоким контрастом: текст тёмный на светлом фоне,
никакого белого или светло-серого текста на белом фоне; неактивные/нулевые значения
тоже должны оставаться читаемыми (серый не светлее #6b7280). Обязательно задай
фон и цвет текста на своём корневом контейнере приложения (а не только на body),
потому что приложение встраивается в страницу; CSS-переменные объявляй на :root
и используй их для текста и фона.
Ширина должна подстраиваться под контейнер: max-width не больше 1000px,
без горизонтальной прокрутки, колонки перестраиваются на узком экране в одну
(не используй фиксированные ширины в пикселях для всей страницы).
HTML, CSS и Vanilla JS должны быть в одном файле, SVG/Canvas допустимы. Никаких
внешних зависимостей, сетевых запросов, API, системных ресурсов, localStorage,
cookie, внешних ссылок, iframe или доступа к родительскому окну. Никаких TODO,
заглушек или заранее записанных ответов. Укажи осмысленный title и viewport.
Если на фотографии нет читаемого учебного материала (пустая доска, стена, размытие, случайный предмет) — вместо приложения верни ровно одну строку: NO_MATERIAL.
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


def _photo_check_body(settings: Settings, jpeg: bytes) -> dict:
    body = {
        'model': settings.simulation_model,
        'messages': [
            {'role': 'user', 'content': [
                {'type': 'text', 'text': PHOTO_CHECK_PROMPT},
                {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(jpeg).decode()}},
            ]},
        ],
    }
    if settings.simulation_provider == 'tokenwave':
        body['reasoning_effort'] = settings.tokenwave_simulation_effort
    else:
        body['thinking'] = {'type': 'disabled'}
    return body


def _parse_json_object(text: str) -> dict:
    """Pull the first JSON object out of a model reply (fences are tolerated)."""
    t = (text or '').strip()
    if t.startswith('```'):
        t = re.sub(r'^```[a-zA-Z0-9]*\s*', '', t)
        t = re.sub(r'\s*```$', '', t)
    start, end = t.find('{'), t.rfind('}')
    if start == -1 or end <= start:
        return {}
    try:
        data = json.loads(t[start:end + 1])
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def photo_has_material(settings: Settings, jpeg: bytes) -> tuple[bool, str]:
    """Quick vision check that the photo actually shows readable study material.

    Returns (usable, reason). A refusal is deliberately conservative: treating a
    genuinely readable board as unusable would block a valid trainer, while
    hallucinating a model from a blank wall or noise produces a useless one.
    When the provider is unavailable the check passes silently so generation
    still works (the HTML quality gate then has the final say).
    """
    if not settings.simulation_api_key:
        return True, ''
    try:
        response = httpx.post(
            settings.simulation_base_url + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.simulation_api_key},
            json=_photo_check_body(settings, jpeg),
            timeout=settings.deepseek_timeout,
        )
        response.raise_for_status()
        content = response.json()['choices'][0]['message']['content']
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError):
        return True, ''
    verdict = _parse_json_object(content)
    if verdict.get('usable') is False:
        reason = str(verdict.get('reason') or 'на фото нет читаемого учебного материала').strip()
        return False, reason
    return True, ''


def _request_body(settings: Settings, jpeg: bytes) -> dict:
    """Provider-specific payload for the streaming app generator.

    TokenWave accepts ``reasoning_effort``; DeepSeek (deepseek-flash) needs the
    reasoning phase switched off explicitly — otherwise it spends the whole
    completion on `reasoning_content` and returns an empty `content`.
    """
    body = {
        'model': settings.simulation_model,
        'stream': True,
        'max_tokens': settings.simulation_max_tokens,
        'messages': [
            {'role': 'system', 'content': SYSTEM_PROMPT},
            {'role': 'user', 'content': [
                {'type': 'text', 'text': 'Создай интерактивную программную модель по всем элементам этой доски.'},
                {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(jpeg).decode()}},
            ]},
        ],
    }
    if settings.simulation_provider == 'tokenwave':
        body['reasoning_effort'] = settings.tokenwave_simulation_effort
    else:
        body['thinking'] = {'type': 'disabled'}
    return body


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
    if not settings.simulation_api_key:
        raise RuntimeError('Не настроен ключ модели для генерации тренажёра')

    raw = ''
    # Whether the model opened its answer with a ```html fence. We strip it
    # from the live preview; the closing fence is dropped at the end only.
    fence = None
    pending_prefix = ''
    try:
        with httpx.stream(
            'POST',
            settings.simulation_base_url + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.simulation_api_key},
            json=_request_body(settings, jpeg),
            timeout=settings.simulation_timeout,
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
    # The prompt asks the model to answer NO_MATERIAL when the photo has no
    # readable notes (blank wall, blur, random objects): no app can be built.
    if len(html) < 400 and NO_MATERIAL in html.upper():
        raise RuntimeError('На фото нет читаемого учебного материала. Попробуйте переснять доску.')
    try:
        validate_simulation_html(html)
    except SimulationQualityError as exc:
        raise RuntimeError(f'Тренажёр не прошёл проверку качества: {exc.reason}. Попробуйте более чёткое фото доски.') from exc
    return {'title': _title(html), 'html': html}


def generate_simulation(settings: Settings, jpeg: bytes) -> dict:
    """Non-streaming wrapper kept for tests and callers that expect a signature."""
    return stream_simulation(settings, jpeg)
