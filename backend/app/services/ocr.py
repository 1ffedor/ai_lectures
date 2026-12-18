"""Cloud OCR layer (no local models).

OCR is a *service* description for the LLM only — it is never rendered as the
notes. The user always sees the original handwriting pixels (PNG blocks).

Provider is selected by OCR_PROVIDER (mathpix | none). When no provider/key is
configured, the NullOCR returns deterministic placeholders so the pipeline can
be exercised without credentials.
"""

from __future__ import annotations

import base64
import hashlib

import httpx

from app.config import Settings


class OCRProvider:
    name = "base"

    def describe(self, png: bytes) -> str:  # pragma: no cover - interface
        raise NotImplementedError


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


def get_ocr(settings: Settings) -> OCRProvider:
    provider = (settings.ocr_provider or "").lower()
    if provider == "mathpix":
        return MathpixOCR(settings.ocr_app_id, settings.ocr_api_key)
    return NullOCR()
