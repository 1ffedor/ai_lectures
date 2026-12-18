import json
import re
from pathlib import Path

DOCKERFILE = Path(__file__).resolve().parent.parent / "Dockerfile"


def test_backend_runs_with_proxy_headers():
    """Backend sits behind the frontend nginx proxy: it must trust X-Forwarded-*."""
    text = DOCKERFILE.read_text(encoding="utf-8")
    match = re.search(r"^CMD\s+(\[.*\])\s*$", text, re.MULTILINE)
    assert match, "Dockerfile must define a JSON CMD"
    cmd = json.loads(match.group(1))
    assert "--proxy-headers" in cmd
    assert "--forwarded-allow-ips=*" in cmd
