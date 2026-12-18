"""Append-only JSONL log of raw LLM replies for the interactive trainer."""

from __future__ import annotations

import json
import time
from pathlib import Path

from app.config import Settings


def log_llm_reply(
    settings: Settings,
    stage: str,
    *,
    raw: str | None,
    parsed: dict | None,
    source: str,
    error: str | None = None,
) -> None:
    """Write one record about an LLM call to storage_dir/logs/trainer_llm.jsonl."""
    try:
        log_dir = Path(settings.storage_dir) / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        record = {
            "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
            "stage": stage,
            "model": settings.trainer_model or settings.deepseek_model,
            "source": source,
            "error": error,
            "raw_len": len(raw or ""),
            "raw_head": (raw or "")[:400],
            "parsed_ok": parsed is not None,
            "parsed_keys": sorted(parsed.keys()) if isinstance(parsed, dict) else [],
            "raw": raw,
        }
        with (log_dir / "trainer_llm.jsonl").open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        # logging must never break the main flow
        pass
