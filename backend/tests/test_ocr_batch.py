import json

import httpx
import numpy as np
import cv2

from app.config import Settings
from app.services.ocr import DeepSeekOCR
from app.services.cv import extract_regions


def test_deepseek_sends_multiple_images_in_one_request():
    requests = []

    def handle(request):
        payload = json.loads(request.content)
        requests.append(payload)
        return httpx.Response(200, json={"choices": [{"message": {
            "content": '{"1": "IRQ", "0": "STI"}',
        }}]})

    settings = Settings(_env_file=None, deepseek_api_key="test", deepseek_model="deepseek-flash")
    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        provider = DeepSeekOCR(settings, client)
        assert provider.describe_many([b"one", b"two"]) == ["STI", "IRQ"]
        assert provider.describe_many([]) == []
    assert len(requests) == 1
    assert requests[0]["thinking"] == {"type": "disabled"}
    assert sum(part["type"] == "image_url" for part in requests[0]["messages"][0]["content"]) == 2


def test_board_uses_one_image_and_cv_refines_the_crop():
    requests = []

    def handle(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
            "blocks": [{"bbox": [100, 100, 400, 400], "text": "IRQ"}]
        })}}]})

    settings = Settings(_env_file=None, deepseek_api_key="test")
    image = np.full((100, 100, 3), 255, dtype=np.uint8)
    mask = np.zeros((100, 100), dtype=np.uint8)
    cv2.rectangle(mask, (12, 12), (53, 38), 255, -1)
    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        regions = DeepSeekOCR(settings, client).describe_board(b"whole board")
    blocks = extract_regions(image, mask, regions, [{"x": 12, "y": 12, "w": 42, "h": 27}])
    assert len(requests) == 1
    assert sum(part["type"] == "image_url" for part in requests[0]["messages"][0]["content"]) == 1
    assert len(blocks) == 1
    assert blocks[0]["ocr_text"] == "IRQ"
    assert blocks[0]["x"] + blocks[0]["w"] >= 54
