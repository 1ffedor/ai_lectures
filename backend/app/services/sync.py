"""Semantic sync: decide add/update/replace/keep for blocks against a new scan.

DeepSeek receives *text descriptions* of old and new blocks and returns a JSON
plan. When no key is configured (or the call fails) a deterministic geometric
fallback decides so the product still works offline.
"""

from __future__ import annotations

import json

import httpx

from app.config import Settings
from app.schemas import BlockOut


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


def geometric_plan(
    existing: list[dict], new_blocks: list[dict]
) -> list[dict]:
    """Deterministic fallback: compare by spatial overlap and description.

    Rules:
      - new block overlaps an existing one and description differs -> update
      - new block overlaps an existing one and description same  -> keep (no dup)
      - new block overlaps nothing                              -> add
      - existing block that disappeared                          -> keep (erased material stays)
    """
    plan: list[dict] = []
    matched_existing: set[str] = set()
    for nb in new_blocks:
        best, best_iou = None, 0.0
        for eb in existing:
            score = _iou(eb, nb)
            if score > best_iou:
                best, best_iou = eb, score
        if best is not None and best_iou >= 0.35:
            matched_existing.add(best["id"])
            if (best.get("ocr_text") or best.get("semantic")) != nb.get("ocr_text"):
                plan.append(
                    {"action": "update", "block_id": best["id"], "new": nb, "confidence": best_iou}
                )
            else:
                plan.append({"action": "keep", "block_id": best["id"], "confidence": best_iou})
        else:
            plan.append({"action": "add", "new": nb, "confidence": 1.0})
    # erased material stays untouched -> keep all unmatched existing blocks
    for eb in existing:
        if eb["id"] not in matched_existing:
            plan.append({"action": "keep", "block_id": eb["id"], "confidence": 1.0})
    return plan


class DeepSeekSync:
    def __init__(self, settings: Settings, client: httpx.Client | None = None):
        self.settings = settings
        self._client = client or httpx.Client(timeout=60)

    @property
    def available(self) -> bool:
        return bool(self.settings.deepseek_api_key)

    def plan(self, existing: list[dict], new_blocks: list[dict]) -> list[dict]:
        if not self.available:
            return geometric_plan(existing, new_blocks)
        prompt = _build_prompt(existing, new_blocks)
        try:
            r = self._client.post(
                f"{self.settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.deepseek_api_key}"},
                json={
                    "model": self.settings.deepseek_model,
                    "messages": [
                        {
                            "role": "system",
                            "content": (
                                "Ты сравниваешь описания блоков рукописного конспекта. "
                                "Верни строго JSON {\"actions\": [{\"action\": \"add|update|replace|keep\", "
                                "\"block_id\": <старый id или null>, \"new_index\": <индекс нового блока или null>}]}. "
                                "Не перегенерируй весь конспект, не создавай дубликаты."
                            ),
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "temperature": 0,
                },
            )
            r.raise_for_status()
            content = r.json()["choices"][0]["message"]["content"]
            actions = json.loads(content).get("actions", [])
            return _normalise_actions(actions, existing, new_blocks)
        except Exception:
            return geometric_plan(existing, new_blocks)


def _build_prompt(existing: list[dict], new_blocks: list[dict]) -> str:
    return json.dumps(
        {
            "existing": [
                {
                    "id": b["id"],
                    "text": b.get("ocr_text"),
                    "semantic": b.get("semantic"),
                    "x": b.get("x"),
                    "y": b.get("y"),
                    "w": b.get("w"),
                    "h": b.get("h"),
                }
                for b in existing
            ],
            "new": [
                {"index": i, "text": b.get("ocr_text"), "x": b.get("x"), "y": b.get("y"), "w": b.get("w"), "h": b.get("h")}
                for i, b in enumerate(new_blocks)
            ],
        },
        ensure_ascii=False,
    )


def _normalise_actions(actions: list[dict], existing: list[dict], new_blocks: list[dict]) -> list[dict]:
    valid_ids = {b["id"] for b in existing}
    out: list[dict] = []
    for a in actions:
        action = a.get("action")
        if action not in {"add", "update", "replace", "keep"}:
            continue
        item = {"action": action, "confidence": float(a.get("confidence", 0.7))}
        if a.get("block_id") in valid_ids:
            item["block_id"] = a["block_id"]
        idx = a.get("new_index")
        if isinstance(idx, int) and 0 <= idx < len(new_blocks):
            item["new"] = new_blocks[idx]
        if action in {"add", "update", "replace"} and "new" not in item:
            continue
        out.append(item)
    if not out:
        return geometric_plan(existing, new_blocks)
    return out
