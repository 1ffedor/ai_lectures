"""Interactive trainer service: board photo -> clarifying questions -> JSON trainer.

The vision model looks at the photo directly (deepseek-flash accepts
`image_url`). When no key is configured, we return a deterministic demo
trainer so the flow can be exercised without credentials.
"""

from __future__ import annotations

import base64

import httpx

from app.config import Settings
from app.services.trainer_prompt import (
    ANALYZE_PROMPT,
    GENERATE_PROMPT,
    normalise_analysis,
    normalise_config,
    parse_json,
)


def _image_part(png: bytes) -> dict:
    b64 = base64.b64encode(png).decode()
    return {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}}


class DeepSeekTrainer:
    def __init__(self, settings: Settings, client: httpx.Client | None = None):
        self.settings = settings
        self._client = client or httpx.Client(timeout=settings.deepseek_timeout)

    @property
    def model(self) -> str:
        return self.settings.trainer_model or self.settings.deepseek_model

    def _ask(self, system_prompt: str, image: bytes, user_text: str = "") -> str | None:
        if not self.settings.deepseek_api_key:
            return None
        content: list[dict] = []
        if user_text:
            content.append({"type": "text", "text": user_text})
        content.append(_image_part(image))
        try:
            r = self._client.post(
                f"{self.settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.deepseek_api_key}"},
                json={
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": content},
                    ],
                    "temperature": 0.2,
                },
            )
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
        except Exception:
            return None

    def analyze(self, image: bytes) -> tuple[dict, str]:
        raw = self._ask(ANALYZE_PROMPT, image)
        data = parse_json(raw) if raw else None
        if data is None:
            return fallback_analysis(), "fallback"
        return normalise_analysis(data), "llm"

    def generate(self, image: bytes, answers: dict) -> tuple[dict, str]:
        answers_text = "\n".join(f"- {k}: {v}" for k, v in answers.items()) or "нет ответов"
        raw = self._ask(
            GENERATE_PROMPT,
            image,
            user_text=f"Ответы пользователя на уточняющие вопросы:\n{answers_text}",
        )
        data = parse_json(raw) if raw else None
        if data is None:
            return fallback_config(), "fallback"
        cfg = normalise_config(data)
        if not cfg["widgets"]:
            return fallback_config(), "fallback"
        return cfg, "llm"


def fallback_analysis() -> dict:
    return {
        "topic": "Учебный материал",
        "summary": "Модель недоступна — показан демо-тренажёр.",
        "questions": [],
    }


def fallback_config() -> dict:
    return {
        "title": "Демо-тренажёр",
        "widgets": [
            {
                "id": "d1",
                "type": "diagram",
                "title": "Обработка прерываний",
                "nodes": [
                    {"id": "n1", "label": "Клавиатура", "detail": "irq0", "group": "device"},
                    {"id": "n2", "label": "IRR", "detail": "Регистр запросов", "group": "controller"},
                    {"id": "n3", "label": "IMR", "detail": "Регистр маски", "group": "controller"},
                    {"id": "n4", "label": "ISR", "detail": "Регистр обслуживаемых", "group": "controller"},
                    {"id": "n5", "label": "МП i8086", "detail": "IF=1", "group": "cpu"},
                ],
                "edges": [
                    {"from": "n1", "to": "n2", "label": "irq0", "style": "line"},
                    {"from": "n2", "to": "n5", "label": "INT", "style": "line"},
                    {"from": "n3", "to": "n5", "label": "маска", "style": "dashed"},
                    {"from": "n4", "to": "n5", "label": "INTA", "style": "line"},
                ],
            },
            {
                "id": "w1",
                "type": "quiz",
                "questions": [
                    {
                        "question": "Что такое IRQ?",
                        "options": ["Линия запроса прерывания", "Регистр памяти", "Тактовый генератор"],
                        "correct": 0,
                        "explanation": "IRQ — Interrupt Request, линия запроса прерывания.",
                    }
                ],
            },
            {
                "id": "w2",
                "type": "cards",
                "cards": [{"front": "IRR", "back": "Регистр запросов прерываний"}],
            },
        ],
    }
