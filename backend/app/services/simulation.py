"""Generate autonomous educational HTML simulations from lecture photos."""

import base64
import re

import httpx

from app.config import Settings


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


def generate_simulation(settings: Settings, jpeg: bytes) -> dict:
    if not settings.tokenwave_api_key:
        raise RuntimeError('Не настроен ключ TokenWave')
    try:
        response = httpx.post(
            settings.tokenwave_base_url.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + settings.tokenwave_api_key},
            json={
                'model': settings.tokenwave_model,
                'reasoning_effort': settings.tokenwave_reasoning_effort,
                'messages': [
                    {'role': 'system', 'content': SYSTEM_PROMPT},
                    {'role': 'user', 'content': [
                        {'type': 'text', 'text': 'Создай интерактивную программную модель по всем элементам этой доски.'},
                        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(jpeg).decode()}},
                    ]},
                ],
            },
            timeout=240,
        )
        response.raise_for_status()
        html = response.json()['choices'][0]['message']['content'].strip()
        html = re.sub(r'^```(?:html)?\s*|\s*```$', '', html, flags=re.I)
        if not re.search(r'<html\b', html, re.I) or not re.search(r'</html\s*>', html, re.I) or not re.search(r'<script\b', html, re.I):
            raise ValueError('incomplete HTML')
        title = re.search(r'<title\b[^>]*>(.*?)</title>', html, re.I | re.S)
        return {'title': title.group(1).strip() if title else 'Интерактивная модель', 'html': html}
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError) as exc:
        raise RuntimeError('Модель не смогла создать полноценное приложение. Попробуйте ещё раз.') from exc
