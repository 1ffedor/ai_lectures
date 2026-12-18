"""OCR layer — descriptions for the semantic sync only.

OCR is a *service* description for the LLM — it is never rendered as the notes.
The user always sees the original handwriting pixels (PNG blocks).

Providers (selected by OCR_PROVIDER):
  - none      : no OCR. DeepSeek can still describe blocks from pixels
                (experimental, see services/vision.py) or the geometric
                fallback is used.
  - mathpix   : Mathpix /v3/text (excellent for formulas & handwriting).
  - deepseek  : asks DeepSeek chat to transcribe the block (only if the
                configured model accepts images; otherwise falls back).

When no provider is configured the NullOCR returns deterministic placeholders so
the pipeline can be exercised without credentials.
"""

from __future__ import annotations

import base64
import hashlib
import json

import httpx

from app.config import Settings


class OCRProvider:
    name = "base"

    def describe(self, png: bytes) -> str:  # pragma: no cover - interface
        raise NotImplementedError

    def describe_many(self, images: list[bytes]) -> list[str]:
        return [self.describe(image) for image in images]


class NullOCR(OCRProvider):
    """Deterministic placeholder description (for demos/tests without a key)."""

    name = "none"

    def describe(self, png: bytes) -> str:
        digest = hashlib.sha1(png).hexdigest()[:8]
        return f"[block {digest}]"


class MathpixOCR(OCRProvider):
    name = "mathpix"

    def __init__(self, app_id: str, api_key: str, client: httpx.Client | None = None):
        self.app_id = app_id
        self.api_key = api_key
        self._client = client or httpx.Client(timeout=30)

    def describe(self, png: bytes) -> str:
        if not self.api_key:
            return NullOCR().describe(png)
        b64 = base64.b64encode(png).decode()
        r = self._client.post(
            "https://api.mathpix.com/v3/text",
            headers={"app_id": self.app_id, "app_key": self.api_key},
            json={"src": f"data:image/png;base64,{b64}", "formats": ["text", "latex_styled"]},
        )
        r.raise_for_status()
        data = r.json()
        return (data.get("latex_styled") or data.get("text") or "").strip()


class DeepSeekOCR(OCRProvider):
    """Ask a DeepSeek model that supports images to transcribe the block.

    DeepSeek's hosted `deepseek-chat` is text-only today, so this provider is
    opt-in: it sends an OpenAI-style image message and returns "" on any error
    (the semantic layer then falls back to geometric matching).
    """

    name = "deepseek"

    def __init__(self, settings: Settings, client: httpx.Client | None = None):
        self.settings = settings
        self._client = client or httpx.Client(timeout=settings.deepseek_timeout)

    def describe(self, png: bytes) -> str:
        return self.describe_many([png])[0]

    def describe_board(self, jpeg: bytes) -> list[dict]:
        """Find complete semantic elements in the context of the whole board."""
        if not self.settings.deepseek_api_key:
            return []
        b64 = base64.b64encode(jpeg).decode()
        prompt = (
            "Распознай ВСЮ учебную доску. Выдели отдельные смысловые блоки: "
            "заголовки, абзацы, формулы, схемы, таблицы и фрагменты кода. "
            "Связанный многострочный код и подписи к схеме должны быть одним блоком. "
            "Сохрани исходный текст, переводы строк и формулы, не домысливай содержание. "
            "Не включай рамку доски, стену, мебель и шум. Верни JSON вида: "
            '{"blocks":[{"bbox":[100,200,400,500],"type":"handwriting","text":"..."}]}. '
            "bbox = [левая, верхняя, правая, нижняя] координаты от 0 до 1000 "
            "относительно всей фотографии, аккуратно охватывающие ВСЮ запись. "
            "Тип: handwriting, formula или drawing. Каждый фрагмент один раз."
        )
        try:
            response = self._client.post(
                f"{self.settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.deepseek_api_key}"},
                json={
                    "model": self.settings.deepseek_model,
                    "thinking": {"type": "disabled"},
                    "response_format": {"type": "json_object"},
                    "max_tokens": 3072,
                    "messages": [{"role": "user", "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                    ]}],
                },
            )
            response.raise_for_status()
            result = json.loads(response.json()["choices"][0]["message"]["content"])
            return result.get("blocks", []) if isinstance(result, dict) else []
        except Exception:
            return []

    def describe_many(self, images: list[bytes]) -> list[str]:
        if not self.settings.deepseek_api_key:
            return NullOCR().describe_many(images)
        descriptions = []
        for start in range(0, len(images), 24):
            descriptions.extend(self._describe_batch(images[start:start + 24]))
        return descriptions

    def _describe_batch(self, images: list[bytes]) -> list[str]:
        content = [{"type": "text", "text": (
            "Распознай отдельные пронумерованные рукописные фрагменты с доски. "
            "Верни JSON-объект: ключ — номер фрагмента, значение — текст, формула LaTeX "
            "или краткое описание схемы. Нечитаемый фрагмент обозначь пустой строкой. "
            "Пример: {\"0\": \"IRQ\", \"1\": \"\"}."
        )}]
        for index, image in enumerate(images):
            b64 = base64.b64encode(image).decode()
            content.extend([
                {"type": "text", "text": f"Фрагмент {index}"},
                {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
            ])
        try:
            r = self._client.post(
                f"{self.settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.deepseek_api_key}"},
                json={
                    "model": self.settings.deepseek_model,
                    "messages": [{"role": "user", "content": content}],
                    "thinking": {"type": "disabled"},
                    "response_format": {"type": "json_object"},
                    "max_tokens": 3072,
                    "temperature": 0,
                },
            )
            r.raise_for_status()
            result = json.loads(r.json()["choices"][0]["message"]["content"])
            return [str(result.get(str(i)) or "").strip() for i in range(len(images))]
        except Exception:
            return [""] * len(images)


def get_ocr(settings: Settings) -> OCRProvider:
    provider = (settings.ocr_provider or "").lower()
    if provider == "mathpix":
        return MathpixOCR(settings.ocr_app_id, settings.ocr_api_key)
    if provider == "deepseek":
        return DeepSeekOCR(settings)
    return NullOCR()
