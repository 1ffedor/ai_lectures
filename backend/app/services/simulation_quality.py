"""Quality gate for generated trainer HTML apps.

The vision model is asked for an interactive model of the board, but sometimes
the reply is a hollow shell — a heading, a slider and a paragraph — or a
fill-in-the-blank quiz. Such a trainer is created "for show" and teaches
nothing. These deterministic checks run on the finished HTML and fail with a
user-readable reason, so the API marks the trainer as `error` (with guidance to
try a clearer photo) instead of saving a useless app.

The checks are intentionally about *structure*, not the topic: they answer
"is this a real interactive model at all?", while the topic is validated
before generation by `photo_has_material`.
"""

from __future__ import annotations

import re

# A working model needs a state, an engine and a renderer. A heading and a
# click counter is ~1000 chars of script; a real model is several thousand.
# The markup budget is intentionally modest: a canvas/SVG app draws most of its
# interface in script, so the visible HTML can stay small while the model is real.
MIN_HTML_CHARS = 6_000
MIN_SCRIPT_CHARS = 2_000
MIN_VISIBLE_CHARS = 1_500

# Controls the user can manipulate: native form/action elements.
_CONTROL_RE = re.compile(
    r"<(?:input|select|button|textarea|canvas|svg)\b",
    re.I,
)

# Event wiring: something has to *react* to the user.
_EVENT_RE = re.compile(
    r"addEventListener\s*\(|on(?:click|input|change|submit|keydown|keyup|pointerdown|mousedown|touchstart)\s*=|requestAnimationFrame\s*\(",
    re.I,
)

# Computation: the app has to calculate instead of printing fixed text.
_LOGIC_RE = re.compile(
    r"\bfunction\b\s+[\w$]+\s*\("
    r"|\(\s*[\w$,\s]*\)\s*=>"
    r"|=>\s*[{(]"
    r"|\bfor\s*\("
    r"|\bwhile\s*\("
    r"|\.map\s*\("
    r"|Math\.",
    re.I,
)

# A quiz masked as a model: radio choices are the giveaway.
_QUIZ_RE = re.compile(
    r"<input\b[^>]*\btype\s*=\s*[\"']?radio\b",
    re.I,
)

# Placeholders that mean the model never produced a real app.
_PLACEHOLDER_RE = re.compile(
    r"TODO|FIXME|Lorem ipsum|\bplaceholder\b|<\s*body\s*>\s*<\s*/body\s*>",
    re.I,
)

# Reset is part of the contract: the user must be able to return to the start.
_RESET_RE = re.compile(r"reset|сброс", re.I)

_SCRIPT_RE = re.compile(r"<script\b[^>]*>(.*?)</script\s*>", re.I | re.S)
_STYLE_RE = re.compile(r"<style\b[^>]*>(.*?)</style\s*>", re.I | re.S)
_TITLE_RE = re.compile(r"<title\b[^>]*>(.*?)</title\s*>", re.I | re.S)


class SimulationQualityError(RuntimeError):
    """The generated app is not a usable trainer, with a user-readable reason."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _strip_styles(html: str) -> str:
    return _STYLE_RE.sub("", html)


def html_quality_issues(html: str) -> list[str]:
    """Return every reason why *html* is not a usable trainer app (empty = good)."""
    if not html or not html.strip():
        return ["модель вернула пустой ответ"]

    issues: list[str] = []
    if not re.search(r"<html\b", html, re.I) or not re.search(r"</html\s*>", html, re.I):
        issues.append("ответ модели не является полным HTML-приложением")

    scripts = "\n".join(m.group(1) for m in _SCRIPT_RE.finditer(html))
    if not scripts.strip():
        issues.append("в приложении нет логики (JavaScript)")
    elif len(scripts) < MIN_SCRIPT_CHARS:
        issues.append("логика приложения слишком примитивна — это не модель доски")

    markup = _strip_styles(html)
    # Drop scripts from the markup budget: the app needs both a visible
    # interface and the code behind it, not one hidden in the other.
    visible = _SCRIPT_RE.sub("", markup)
    if len(visible) < MIN_VISIBLE_CHARS:
        issues.append("в приложении почти нет интерфейса модели")

    if not _CONTROL_RE.search(visible):
        issues.append("в приложении нет элементов управления")

    if not _EVENT_RE.search(scripts):
        issues.append("интерфейс не реагирует на действия пользователя")

    if not _LOGIC_RE.search(scripts):
        issues.append("в приложении нет вычислений: оно ничего не моделирует")

    if not _RESET_RE.search(html):
        issues.append("в приложении нет сброса в исходное состояние")

    if _PLACEHOLDER_RE.search(html):
        issues.append("в приложении остались заглушки вместо модели")

    if _QUIZ_RE.search(visible):
        issues.append("модель сделала тест вместо интерактивной модели")

    title = _TITLE_RE.search(html)
    if title and not title.group(1).strip():
        issues.append("у приложения нет названия")

    return issues


def validate_simulation_html(html: str) -> None:
    """Raise SimulationQualityError describing all problems in *html*."""
    issues = html_quality_issues(html)
    if issues:
        raise SimulationQualityError("; ".join(issues))
