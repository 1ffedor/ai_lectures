"""Prompts + validation for the interactive trainer.

Two stages:
  1. analyze: vision LLM looks at the photo, identifies the topic and asks
     2-4 clarifying questions (options + free-form answer).
  2. generate: LLM turns the concept into a *self-contained web app*
     (vanilla HTML/CSS/JS) that models the studied system: state, engine,
     renderer, controls, events, reset. The app is rendered in a sandboxed
     <iframe srcdoc> so the generated code never touches our page.
"""

from __future__ import annotations

import json
import re

APP_TYPES = ("simulation", "virtual_lab", "interactive_scheme", "algorithm_visualizer",
             "math_model", "virtual_device", "sandbox", "step_debugger")

ANALYZE_PROMPT = """Ты — методист, который превращает фотографию учебной доски в интерактивное
учебное приложение.

Посмотри на фото и сделай две вещи:
1. Определи тему материала (одно короткое предложение на русском) и что именно на доске
   (схемы, формулы, таблицы, списки, код, временные диаграммы).
2. Придумай 2-4 коротких уточняющих вопроса, чтобы приложение подошло пользователю:
   например, что важнее исследовать, какие параметры задать, какой уровень детализации.
   У каждого вопроса 2-5 вариантов ответа и возможность вписать свой вариант.

Верни ТОЛЬКО JSON:
{
  "topic": "Тема",
  "summary": "Что на доске, в 1-2 предложениях",
  "questions": [
    {"id": "focus", "question": "...", "options": ["...", "..."], "allow_custom": true}
  ]
}
Вопросы — по-русски, без нумерации. Если всё и так ясно — можешь задать 1-2 вопроса."""

GENERATE_PROMPT = """Ты — инженер-методист. Твоя задача — превратить изучаемую концепцию
с фотографии доски в ПРОГРАММНУЮ МОДЕЛЬ, с которой пользователь может непосредственно
взаимодействовать.

НЕ генерируй тесты, опросы, викторины, карточки, списки вопросов или текстовые уроки.
Пользователь должен управлять работающей системой и видеть результат своих действий.

Архитектура каждого приложения:
• State: внутреннее состояние моделируемой системы.
• Engine: математическая или алгоритмическая логика изменения состояния.
• Renderer: визуальное отображение текущего состояния.
• Controls: элементы управления системой.
• Events: обработчики действий пользователя.
• Reset: восстановление исходного состояния.

Интерфейс должен отображать реальные результаты выполнения программной логики, а не
заранее подготовленные ответы. Каждое действие пользователя должно изменять состояние
системы и немедленно обновлять визуальное представление.

Самостоятельно определи наиболее подходящий тип интерактивности по материалу:
симуляция процесса, виртуальная лаборатория, интерактивная схема, визуализатор алгоритма,
управляемая математическая модель, виртуальное устройство, интерактивная песочница,
пошаговый отладчик и т.п.

Примеры:
- Если материал описывает микропроцессор — создай виртуальный микропроцессор с изменяемыми
  регистрами, вводом команд, обработкой событий и визуализацией внутренних процессов.
  Не спрашивай, что будет при выполнении команды — позволь выполнить и увидеть результат.
- Если материал описывает формулу — создай интерактивную модель с изменяемыми переменными
  и вычисляемым результатом.
- Если материал описывает алгоритм — реализуй алгоритм с визуализацией каждого шага.

Технические требования:
- HTML5, CSS3 и Vanilla JavaScript (без внешних зависимостей, без CDN).
- При необходимости SVG и Canvas для схем, графиков и анимаций.
- Код самодостаточный, все элементы управления имеют реализованные обработчики событий.
- Никаких заглушек, псевдокода, TODO или несуществующих функций.
- Поддержка мобильных экранов и сенсорного управления.
- Сохраняй исходные условия учебной задачи и корректность моделируемого процесса.

К фотографии приложены ответы пользователя на уточняющие вопросы — учти их.

Верни ТОЛЬКО валидный JSON такой структуры (без Markdown, без пояснений, без текста
за пределами JSON):
{
  "title": "Название приложения",
  "description": "Краткое описание возможностей",
  "type": "simulation",
  "html": "Полная HTML-разметка содержимого приложения (без <html>/<head>/<body>, только внутренняя разметка)",
  "css": "Полный CSS-код приложения",
  "javascript": "Полный исполняемый JavaScript-код приложения"
}

Не сокращай код. Все необходимые функции должны быть реализованы полностью.
Экранируй переводы строк и кавычки корректно, чтобы JSON был валидным.
Главный критерий качества: пользователь изучает концепцию через управление работающей
системой, а не через ответы на вопросы."""


def _strip_json(text: str) -> str:
    """Extract the first {...} object from a model reply."""
    t = (text or "").strip()
    if t.startswith("```"):
        t = re.sub(r"^```[a-zA-Z0-9]*\s*", "", t)
        t = re.sub(r"\s*```$", "", t)
    start, end = t.find("{"), t.rfind("}")
    if start != -1 and end != -1 and end > start:
        return t[start : end + 1]
    return t


def parse_json(text: str) -> dict | None:
    try:
        data = json.loads(_strip_json(text))
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def normalise_analysis(data: dict) -> dict:
    questions = []
    for q in data.get("questions") or []:
        if not isinstance(q, dict):
            continue
        text = str(q.get("question") or "").strip()
        options = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
        if not text or not options:
            continue
        questions.append(
            {
                "id": str(q.get("id") or f"q{len(questions) + 1}"),
                "question": text,
                "options": options[:5],
                "allow_custom": bool(q.get("allow_custom", True)),
            }
        )
    return {
        "topic": str(data.get("topic") or "Учебный материал").strip(),
        "summary": str(data.get("summary") or "").strip(),
        "questions": questions[:4],
    }


def normalise_app(data: dict) -> dict | None:
    """Validate the self-contained app payload. Returns None if unusable."""
    if not isinstance(data, dict):
        return None
    html = str(data.get("html") or "").strip()
    css = str(data.get("css") or "").strip()
    js = str(data.get("javascript") or "").strip()
    if not html or not js:
        return None
    app_type = str(data.get("type") or "simulation").strip().lower()
    if app_type not in APP_TYPES:
        app_type = "simulation"
    return {
        "title": str(data.get("title") or "Интерактивное приложение").strip()[:160],
        "description": str(data.get("description") or "").strip()[:600],
        "type": app_type,
        "html": html,
        "css": css,
        "javascript": js,
    }


def build_document(app: dict) -> str:
    """Assemble the app into a single self-contained HTML document for an iframe."""
    return (
        "<!doctype html><html lang=\"ru\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        f"<title>{_escape(app.get('title', ''))}</title>"
        f"<style>{app.get('css', '')}</style></head>"
        f"<body>{app.get('html', '')}"
        f"<script>{app.get('javascript', '')}</script></body></html>"
    )


def _escape(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )
