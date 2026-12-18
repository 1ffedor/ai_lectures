"""Interactive trainer service: board photo -> clarifying questions -> live web app.

The vision model looks at the photo directly (deepseek-flash accepts
`image_url`). When no key is configured, we return a deterministic demo app
so the flow can be exercised without credentials.
"""

from __future__ import annotations

import base64

import httpx

from app.config import Settings
from app.services.trainer_log import log_llm_reply
from app.services.trainer_prompt import (
    ANALYZE_PROMPT,
    GENERATE_PROMPT,
    normalise_analysis,
    normalise_app,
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

    def _ask(
        self,
        system_prompt: str,
        image: bytes,
        user_text: str = "",
        timeout: float | None = None,
        model: str | None = None,
    ) -> str | None:
        if not self.settings.trainer_effective_key:
            return None
        content: list[dict] = []
        if user_text:
            content.append({"type": "text", "text": user_text})
        content.append(_image_part(image))
        try:
            r = self._client.post(
                f"{self.settings.trainer_effective_base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.trainer_effective_key}"},
                json={
                    "model": model or self.model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": content},
                    ],
                    "temperature": 0.2,
                },
                timeout=timeout if timeout is not None else self.settings.deepseek_timeout,
            )
            r.raise_for_status()
            body = r.json()
            return body["choices"][0]["message"]["content"]
        except Exception as exc:
            log_llm_reply(self.settings, "error", raw=None, parsed=None, source="error", error=str(exc))
            return None

    def analyze(self, image: bytes, model: str | None = None) -> tuple[dict, str]:
        raw = self._ask(ANALYZE_PROMPT, image, model=model)
        data = parse_json(raw) if raw else None
        if data is None:
            log_llm_reply(self.settings, "analyze", raw=raw, parsed=None, source="fallback")
            return fallback_analysis(), "fallback"
        log_llm_reply(self.settings, "analyze", raw=raw, parsed=data, source="llm")
        return normalise_analysis(data), "llm"

    def generate(self, image: bytes, answers: dict, model: str | None = None) -> tuple[dict, str]:
        answers_text = "\n".join(f"- {k}: {v}" for k, v in answers.items()) or "нет ответов"
        raw = self._ask(
            GENERATE_PROMPT,
            image,
            user_text=f"Ответы пользователя на уточняющие вопросы:\n{answers_text}",
            timeout=self.settings.trainer_generate_timeout,
            model=model,
        )
        data = parse_json(raw) if raw else None
        if data is None:
            log_llm_reply(self.settings, "generate", raw=raw, parsed=None, source="fallback")
            return fallback_app(), "fallback"
        app = normalise_app(data)
        if app is None:
            log_llm_reply(self.settings, "generate", raw=raw, parsed=data, source="fallback")
            return fallback_app(), "fallback"
        log_llm_reply(self.settings, "generate", raw=raw, parsed=data, source="llm")
        return app, "llm"


def fallback_analysis() -> dict:
    return {
        "topic": "Учебный материал",
        "summary": "Модель недоступна — показано демо-приложение.",
        "questions": [],
    }


def fallback_app() -> dict:
    """A small working model (counter + state) so the flow works without a key."""
    return {
        "title": "Демо: интерактивная модель",
        "description": "Пример управляемой модели состояния: изменяйте значение и наблюдайте результат.",
        "type": "simulation",
        "html": """
<div class="wrap">
  <h1 id="title">Интерактивная модель</h1>
  <div class="stage">
    <div class="grid" id="grid"></div>
  </div>
  <div class="controls">
    <label>Значение: <span id="val">0</span></label>
    <input id="slider" type="range" min="0" max="10" value="0" step="1">
    <button id="reset">Сброс</button>
  </div>
</div>
""",
        "css": """
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0}
.wrap{max-width:720px;margin:0 auto;padding:16px}
h1{font-size:18px;text-align:center}
.stage{display:flex;justify-content:center;margin:16px 0}
.grid{display:grid;grid-template-columns:repeat(5,24px);gap:6px}
.cell{width:24px;height:24px;border-radius:4px;background:#1e293b;transition:background .15s}
.cell.on{background:#6366f1}
.controls{display:flex;flex-direction:column;gap:8px;align-items:center}
input[type=range]{width:100%;max-width:300px}
button{padding:8px 16px;border-radius:8px;border:0;background:#6366f1;color:#fff;font-size:14px}
""",
        "javascript": """
const state = { value: 0, max: 10 };
const slider = document.getElementById('slider');
const val = document.getElementById('val');
const grid = document.getElementById('grid');

for (let i = 0; i < state.max; i++) {
  const c = document.createElement('div');
  c.className = 'cell';
  grid.appendChild(c);
}

function render() {
  val.textContent = state.value;
  slider.value = state.value;
  [...grid.children].forEach((c, i) => c.classList.toggle('on', i < state.value));
}

slider.addEventListener('input', (e) => {
  state.value = Number(e.target.value);
  render();
});

document.getElementById('reset').addEventListener('click', () => {
  state.value = 0;
  render();
});

render();
""",
    }
