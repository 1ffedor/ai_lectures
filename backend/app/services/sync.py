"""Semantic sync: decide add/update/replace/attach/keep for blocks against a new scan.

DeepSeek receives *text descriptions* of old and new blocks and returns a JSON
plan. When no key is configured (or the call fails) a deterministic geometric
fallback decides so the product still works offline.
"""

from __future__ import annotations

import json
import re

import httpx

from app.config import Settings

ACTIONS = {"add", "update", "replace", "attach", "keep"}
LOW_CONFIDENCE = 0.6


def _iou(a: dict, b: dict) -> float:
    ax1, ay1, ax2, ay2 = a["x"], a["y"], a["x"] + a["w"], a["y"] + a["h"]
    bx1, by1, bx2, by2 = b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = a["w"] * a["h"]
    area_b = b["w"] * b["h"]
    union = area_a + area_b - inter
    return inter / union if union else 0.0


def _is_placeholder(text: str | None) -> bool:
    t = (text or "").strip()
    return t == "" or (t.startswith("[block ") and t.endswith("]"))


def _norm(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def _same_content(a: dict, b: dict) -> bool:
    """Heuristic: does the new block show the same content as the existing one?

    When both descriptions are real (OCR/DESCRIBE), compare them. When OCR is
    absent (placeholder) the pixels are the only source of truth, but PNG
    bytes are not stable across crops (morphological ops depend on neighbours),
    so compare geometry: close footprint = same block."""
    ta, tb = _norm(a.get("ocr_text")), _norm(b.get("ocr_text"))
    if ta == tb:
        return True
    if _is_placeholder(ta) and _is_placeholder(tb):
        # Same board content is a few pixels apart after grid snapping; being
        # within tolerance on all sides means it is the same handwriting.
        for k, tol in (("x", 8.0), ("y", 10.0), ("w", 6.0), ("h", 6.0)):
            if abs(float(a.get(k, 0)) - float(b.get(k, 0))) > tol:
                return False
        return True
    return False


def geometric_plan(existing: list[dict], new_blocks: list[dict]) -> list[dict]:
    """Deterministic fallback: compare by spatial overlap and description.

    Rules:
      - new block overlaps an existing one and description differs -> update
      - new block overlaps an existing one and description same  -> keep (no dup)
      - new block inside an existing block (teacher appended to it) -> attach
      - new block overlaps nothing                              -> add
      - existing block that disappeared                          -> keep (erased material stays)
    """
    plan: list[dict] = []
    matched_existing: set[str] = set()
    for idx, nb in enumerate(new_blocks):
        best, best_iou, best_cover = None, 0.0, 0.0
        nb_area = max(1.0, nb["w"] * nb["h"])
        for eb in existing:
            score = _iou(eb, nb)
            if score > best_iou:
                best, best_iou = eb, score
                # how much of the *new* block lies inside the existing one
                ix1, iy1 = max(eb["x"], nb["x"]), max(eb["y"], nb["y"])
                ix2, iy2 = min(eb["x"] + eb["w"], nb["x"] + nb["w"]), min(eb["y"] + eb["h"], nb["y"] + nb["h"])
                inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
                best_cover = inter / nb_area
        if best is not None and best_iou >= 0.35:
            matched_existing.add(best["id"])
            if not _same_content(best, nb):
                plan.append(
                    {"action": "update", "block_id": best["id"], "new": nb, "new_index": idx, "confidence": best_iou}
                )
            else:
                plan.append(
                    {"action": "keep", "block_id": best["id"], "new_index": idx, "confidence": best_iou}
                )
        elif best is not None and best_cover >= 0.7 and not _same_content(best, nb):
            matched_existing.add(best["id"])
            plan.append(
                {"action": "attach", "block_id": best["id"], "new": nb, "new_index": idx, "confidence": 0.62}
            )
        else:
            plan.append({"action": "add", "new": nb, "new_index": idx, "confidence": 1.0})
    # erased material stays untouched -> keep all unmatched existing blocks
    for eb in existing:
        if eb["id"] not in matched_existing:
            plan.append({"action": "keep", "block_id": eb["id"], "confidence": 1.0})
    return plan


SYSTEM_PROMPT = (
    "Ты — компонент синхронизации цифровой тетради BoardSync AI. "
    "Тебе даны блоки существующего конспекта лекции (existing) и блоки нового "
    "снимка доски (new). Оба набора — независимые фрагменты рукописного текста "
    "с координатами страницы (x, y, w, h) и распознанным текстом. "
    "Определи для каждого нового блока действие и верни СТРОГО JSON:\n"
    '{"actions": [{"action": "add|update|replace|attach|keep", '
    '"block_id": "<id старого блока или null>", "new_index": <индекс нового блока или null>, '
    '"confidence": <0..1>, "reason": "<одна фраза>"}]}\n'
    "Правила:\n"
    "- add: нового материала нет в конспекте (новая строка, формула, рисунок).\n"
    "- update/replace: преподаватель исправил или дописал ранее существовавший блок; "
    "block_id — какой блок заменить, new_index — новый блок. Заменяй только изменённый фрагмент.\n"
    "- attach: новый небольшой блок (дополнение: +const, знак, подпись) относится к "
    "существующему блоку и должен лечь рядом с ним; block_id — существующий блок.\n"
    "- keep: блок уже есть в конспекте без изменений — НЕ создавай дубликат. "
    "Если преподаватель стёрл доску или часть записей — старые блоки остаются (keep), "
    "не удаляй их.\n"
    "- Если изменение неоднозначно (низкая уверенность), поставь confidence < 0.6 и объясни в reason.\n"
    "Не перегенерируй весь конспект, не отвечай текстом вне JSON."
)


class DeepSeekSync:
    def __init__(self, settings: Settings, client: httpx.Client | None = None):
        self.settings = settings
        self._client = client or httpx.Client(timeout=settings.deepseek_timeout)

    @property
    def available(self) -> bool:
        return bool(self.settings.deepseek_api_key)

    def plan(self, existing: list[dict], new_blocks: list[dict]) -> list[dict]:
        fallback = geometric_plan(existing, new_blocks)
        if not self.available:
            return fallback
        if not new_blocks:
            return fallback
        if not existing:
            return fallback
        prompt = _build_prompt(existing, new_blocks)
        try:
            r = self._client.post(
                f"{self.settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.deepseek_api_key}"},
                json={
                    "model": self.settings.deepseek_model,
                    "thinking": {"type": "disabled"},
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "temperature": 0,
                },
            )
            r.raise_for_status()
            content = r.json()["choices"][0]["message"]["content"]
            actions = json.loads(content).get("actions", [])
            return _normalise_actions(actions, existing, new_blocks, fallback)
        except Exception:
            return fallback


def _public_block(b: dict) -> dict:
    return {
        "id": b["id"],
        "text": b.get("ocr_text"),
        "semantic": b.get("semantic"),
        "type": b.get("block_type"),
        "page": b.get("page", 0),
        "x": round(b.get("x", 0), 1),
        "y": round(b.get("y", 0), 1),
        "w": round(b.get("w", 0), 1),
        "h": round(b.get("h", 0), 1),
    }


def _build_prompt(existing: list[dict], new_blocks: list[dict]) -> str:
    return json.dumps(
        {
            "existing": [_public_block(b) for b in existing],
            "new": [
                {
                    "index": i,
                    "text": b.get("ocr_text"),
                    "type": b.get("block_type"),
                    "x": round(b.get("x", 0), 1),
                    "y": round(b.get("y", 0), 1),
                    "w": round(b.get("w", 0), 1),
                    "h": round(b.get("h", 0), 1),
                }
                for i, b in enumerate(new_blocks)
            ],
        },
        ensure_ascii=False,
    )


def _normalise_actions(
    actions: list[dict],
    existing: list[dict],
    new_blocks: list[dict],
    fallback: list[dict] | None = None,
) -> list[dict]:
    """Validate LLM actions. Every new block must be covered exactly once;
    anything the LLM missed is filled from the geometric fallback. Ambiguous
    decisions (low confidence / missing block_id for a replacement) are turned
    into `needs_review` so the UI asks the user."""
    valid_ids = {b["id"] for b in existing}
    out: list[dict] = []
    used_new: set[int] = set()
    seen_block: set[str] = set()

    for a in actions:
        if not isinstance(a, dict):
            continue
        action = a.get("action")
        if action not in ACTIONS:
            continue
        item: dict = {
            "action": action,
            "confidence": _clamp(a.get("confidence", 0.7)),
            "reason": str(a.get("reason") or ""),
            "source": "ai",
        }
        idx = a.get("new_index")
        if not isinstance(idx, int) or not (0 <= idx < len(new_blocks)) or idx in used_new:
            idx = None
        if idx is None and a.get("new_index") is None and action != "keep":
            # LLM may refer to the new block via "new": {"index": n}
            nested = a.get("new")
            if isinstance(nested, dict):
                ni = nested.get("index", nested.get("new_index"))
                if isinstance(ni, int) and 0 <= ni < len(new_blocks) and ni not in used_new:
                    idx = ni
        if idx is not None:
            item["new"] = new_blocks[idx]
            item["new_index"] = idx
        bid = a.get("block_id")
        if bid in valid_ids and bid not in seen_block:
            item["block_id"] = bid

        if action == "keep":
            if "block_id" not in item:
                # a `keep` without a block is meaningless — let fallback decide for the new block
                continue
            if "new_index" in item:
                used_new.add(item["new_index"])
            seen_block.add(item["block_id"])
            out.append(item)
            continue

        if "new" not in item:
            continue
        used_new.add(item["new_index"])
        if action == "add":
            item.pop("block_id", None)
            out.append(item)
            continue
        # update / replace / attach need an existing target
        if "block_id" not in item:
            item["needs_review"] = True
            item["action"] = "update"
            item["reason"] = item["reason"] or "Не указан блок для замены"
        elif item["block_id"] in seen_block:
            # two new blocks claiming the same old block -> ambiguous
            item["needs_review"] = True
        if "block_id" in item:
            seen_block.add(item["block_id"])
        out.append(item)

    # fill gaps from the fallback so no new material is silently lost
    if fallback:
        for fb in fallback:
            if fb["action"] == "keep":
                if fb.get("block_id") and fb["block_id"] not in seen_block:
                    out.append(fb)
                continue
            # find the matching new block index in fallback's object identity
            fidx = None
            for i, nb in enumerate(new_blocks):
                if nb is fb.get("new"):
                    fidx = i
                    break
            if fidx is None or fidx in used_new:
                continue
            used_new.add(fidx)
            item = dict(fb)
            item["new_index"] = fidx
            item.setdefault("source", "fallback")
            out.append(item)

    if not out:
        return fallback or []
    return out


def _clamp(v) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0.7
    return max(0.0, min(1.0, f))
