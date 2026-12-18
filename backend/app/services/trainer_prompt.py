"""Prompts + validation for the interactive trainer.

The LLM is a *content* generator: it looks at the board photo (vision model)
and returns a strict JSON config. The widget types are fixed on our side,
so nothing executable ever leaves the server.
"""

from __future__ import annotations

import json
import re

WIDGET_TYPES = ("diagram", "quiz", "match", "order", "cards")

ANALYZE_PROMPT = """Ты — методист, который превращает фотографию учебной доски в интерактивный тренажёр.

Посмотри на фото и сделай две вещи:
1. Определи тему материала (одно короткое предложение на русском) и что именно на доске (схемы, формулы, таблицы, списки).
2. Если для хорошего тренажёра тебе чего-то не хватает (непонятно, кому это, что важнее
   потренировать, нужен ли конкретный формат), придумай 2-4 коротких уточняющих вопроса.
   У каждого вопроса 2-5 вариантов ответа; пользователь может выбрать вариант или
   вписать свой. Если на фото всё понятно — можешь задать 0-2 вопроса, не выдумывай лишнего.

Верни ТОЛЬКО JSON такого вида:
{
  "topic": "Тема",
  "summary": "Что на доске, в 1-2 предложениях",
  "questions": [
    {"id": "audience", "question": "...", "options": ["...", "..."], "allow_custom": true},
    {"id": "focus", "question": "...", "options": ["...", "..."], "allow_custom": true}
  ]
}
Опции должны быть короткими строками. Вопросы — по-русски, без нумерации. "allow_custom": true
означает, что пользователь может вписать свой вариант."""

GENERATE_PROMPT = """Ты — методист, который собирает интерактивный тренажёр по фотографии учебной доски.

К фотографии приложены ответы пользователя на уточняющие вопросы. Построй тренажёр по материалу
на фото и верни ТОЛЬКО JSON:

{
  "title": "Короткое название тренажёра",
  "widgets": [
    {"id": "d1", "type": "diagram", "title": "Схема", "nodes": [
      {"id": "n1", "label": "IRR", "detail": "Регистр запросов прерываний", "group": "controller"},
      {"id": "n2", "label": "Клавиатура", "detail": "irq0", "group": "device"}
    ], "edges": [
      {"from": "n2", "to": "n1", "label": "irq0", "style": "line"}
    ]},
    {"id": "w1", "type": "quiz", "questions": [
      {"question": "...", "options": ["..."], "correct": 0, "explanation": "..."}
    ]},
    {"id": "w2", "type": "match", "instruction": "...", "pairs": [
      {"left": "...", "right": "..."}
    ]},
    {"id": "w3", "type": "order", "instruction": "...", "items": ["...", "...", "..."]},
    {"id": "w4", "type": "cards", "cards": [
      {"front": "термин", "back": "определение"}
    ]}
  ]
}

Правила:
- Используй ТОЛЬКО эти 5 типов: diagram, quiz, match, order, cards.
- diagram: ОПИСЫВАЙ структуру схемы с доски как граф. Если на фото есть схема/блок-диаграмма/
  структура (например IRR/IMR/ISR -> МП, блоки, модули, связанные стрелками) — обязательно
  сделай diagram ПЕРВЫМ виджетом. Узлы: короткая подпись (2-6 слов), detail — расшифровка.
  group — опциональная группа (device, controller, cpu, bus, other). edges: from/to — id узлов,
  label — подпись на стрелке (например irq0, INT, IRQ-маска), style: line | dashed.
  Только рёбра, которые реально есть на фото! Не выдумывай связи.
- quiz: 4+ вопросов, у каждого 3-4 варианта, correct — индекс верного (0-3), explanation — 1 предложение.
- match: 3+ пар, левая и правая части — разные факты.
- order: 4+ элементов в правильном порядке (хронология, этапы, цикл).
- cards: 4+ карточек с термином и определением.
- Контент строго про то, что на фотографии. Если чего-то на фото нет — не придумывай.
- Никакого текста вокруг JSON, никаких markdown-блоков."""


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


def _norm_question(q: dict) -> dict | None:
    if not isinstance(q, dict):
        return None
    text = str(q.get("question") or "").strip()
    options = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
    if not text or len(options) < 2:
        return None
    correct = q.get("correct", 0)
    if not isinstance(correct, int) or not 0 <= correct < len(options):
        correct = 0
    return {
        "question": text,
        "options": options,
        "correct": correct,
        "explanation": str(q.get("explanation") or "").strip(),
    }


def _norm_diagram(w: dict) -> dict | None:
    nodes = []
    seen: set[str] = set()
    for raw in w.get("nodes") or []:
        if not isinstance(raw, dict):
            continue
        nid = str(raw.get("id") or "").strip()
        label = str(raw.get("label") or "").strip()
        if not nid or not label or nid in seen:
            continue
        seen.add(nid)
        nodes.append(
            {
                "id": nid,
                "label": label[:60],
                "detail": str(raw.get("detail") or "").strip()[:240],
                "group": str(raw.get("group") or "other").strip()[:24],
            }
        )
    if len(nodes) < 2:
        return None
    edges = []
    for raw in w.get("edges") or []:
        if not isinstance(raw, dict):
            continue
        frm = str(raw.get("from") or "").strip()
        to = str(raw.get("to") or "").strip()
        if frm not in seen or to not in seen or frm == to:
            continue
        edges.append(
            {
                "from": frm,
                "to": to,
                "label": str(raw.get("label") or "").strip()[:40],
                "style": "dashed" if str(raw.get("style") or "").lower() == "dashed" else "line",
            }
        )
    return {
        "id": str(w.get("id") or f"d{len(nodes)}"),
        "type": "diagram",
        "title": str(w.get("title") or "").strip()[:120],
        "nodes": nodes[:40],
        "edges": edges[:80],
    }


def _norm_widget(w: dict) -> dict | None:
    if not isinstance(w, dict):
        return None
    wtype = str(w.get("type") or "").lower()
    wid = str(w.get("id") or f"w{abs(hash(json.dumps(w, sort_keys=True))) % 10000}")
    if wtype == "diagram":
        d = _norm_diagram({**w, "id": wid})
        return d
    if wtype == "quiz":
        questions = [n for n in (_norm_question(q) for q in (w.get("questions") or [])) if n]
        return {"id": wid, "type": "quiz", "questions": questions} if questions else None
    if wtype == "match":
        pairs = []
        for p in w.get("pairs") or []:
            if isinstance(p, dict) and str(p.get("left") or "").strip() and str(p.get("right") or "").strip():
                pairs.append({"left": str(p["left"]).strip(), "right": str(p["right"]).strip()})
        return {"id": wid, "type": "match", "instruction": str(w.get("instruction") or "").strip(), "pairs": pairs} if len(pairs) >= 2 else None
    if wtype == "order":
        items = [str(i).strip() for i in (w.get("items") or []) if str(i).strip()]
        return {"id": wid, "type": "order", "instruction": str(w.get("instruction") or "").strip(), "items": items} if len(items) >= 2 else None
    if wtype == "cards":
        cards = []
        for c in w.get("cards") or []:
            if isinstance(c, dict) and str(c.get("front") or "").strip() and str(c.get("back") or "").strip():
                cards.append({"front": str(c["front"]).strip(), "back": str(c["back"]).strip()})
        return {"id": wid, "type": "cards", "cards": cards} if cards else None
    return None


def normalise_config(data: dict) -> dict:
    """Keep only well-formed widgets; the frontend renders a fixed set."""
    widgets = [n for n in (_norm_widget(w) for w in (data.get("widgets") or [])) if n]
    # diagram is the visual core (scheme from the board): show it first if present
    widgets.sort(key=lambda w: 0 if w.get("type") == "diagram" else 1)
    return {
        "title": str(data.get("title") or "Тренажёр по лекции").strip(),
        "widgets": widgets[:6],
    }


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
                # user can always type their own answer, unless explicitly disabled
                "allow_custom": bool(q.get("allow_custom", True)),
            }
        )
    return {
        "topic": str(data.get("topic") or "Учебный материал").strip(),
        "summary": str(data.get("summary") or "").strip(),
        "questions": questions[:4],
    }
