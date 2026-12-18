"""Computer-vision pipeline: board cleanup + handwriting block extraction.

No generative redrawing: handwriting is cut from the original pixels into
transparent PNG blocks so shapes and colours are preserved.
"""

from __future__ import annotations

import cv2
import numpy as np

MIN_BLOCK_AREA = 900  # px^2


def _order_points(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype="float32")
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    d = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(d)]
    rect[3] = pts[np.argmax(d)]
    return rect


def _perspective_warp(image: np.ndarray, pts: np.ndarray) -> np.ndarray:
    rect = _order_points(pts)
    tl, tr, br, bl = rect
    w_a = np.linalg.norm(br - bl)
    w_b = np.linalg.norm(tr - tl)
    h_a = np.linalg.norm(tr - br)
    h_b = np.linalg.norm(tl - bl)
    max_w = max(int(w_a), int(w_b))
    max_h = max(int(h_a), int(h_b))
    if max_w < 50 or max_h < 50:
        return image
    dst = np.array(
        [[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]], dtype="float32"
    )
    m = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(image, m, (max_w, max_h))


def find_board_quad(image_bgr: np.ndarray) -> np.ndarray | None:
    """Find the largest 4-point contour (assumed to be the board)."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 50, 150)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=1)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]
    img_area = image_bgr.shape[0] * image_bgr.shape[1]
    for c in contours:
        area = cv2.contourArea(c)
        if area < 0.15 * img_area:
            continue
        peri = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.02 * peri, True)
        if len(approx) == 4:
            return approx.reshape(4, 2).astype("float32")
    return None


def straighten_board(image_bgr: np.ndarray) -> np.ndarray:
    quad = find_board_quad(image_bgr)
    if quad is not None:
        return _perspective_warp(image_bgr, quad)
    return image_bgr.copy()


def _ink_mask(image_bgr: np.ndarray) -> np.ndarray:
    """Mask of dark writing on a light board (binary, opencv)."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (3, 3), 0)
    _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    # close gaps inside strokes; remove tiny specks
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return mask


def clean_background(image_bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (clean_board_bgr, ink_mask). Normalises the board to near-white."""
    mask = _ink_mask(image_bgr)
    # estimate board colour from non-ink pixels
    non_ink = image_bgr[mask == 0]
    board_color = (
        np.median(non_ink, axis=0) if non_ink.size else np.array([255, 255, 255])
    )
    board_color = np.clip(board_color, 200, 255)
    # whiten background: replace non-ink pixels by a uniform light board
    clean = np.full_like(image_bgr, 255)
    clean[mask > 0] = image_bgr[mask > 0]
    return clean, mask


def extract_blocks(image_bgr: np.ndarray, min_area: int = MIN_BLOCK_AREA) -> list[dict]:
    """Cut handwriting regions into transparent PNG blocks.

    Returns list of dicts: {x, y, w, h, png: bytes, crop_bgr}.
    Coordinates are in the straightened image's pixel space.
    """
    straight = straighten_board(image_bgr)
    clean, mask = clean_background(straight)
    # dilate so nearby strokes merge into lines/regions
    grouped = cv2.dilate(mask, np.ones((15, 25), np.uint8), iterations=1)
    contours, _ = cv2.findContours(grouped, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    blocks: list[dict] = []
    for c in contours:
        x, y, w, h = cv2.boundingRect(c)
        if w * h < min_area:
            continue
        pad = 2
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(clean.shape[1], x + w + pad), min(clean.shape[0], y + h + pad)
        crop_bgr = clean[y0:y1, x0:x1]
        crop_mask = mask[y0:y1, x0:x1]
        if crop_mask.sum() == 0:
            continue
        # transparent PNG: alpha = ink mask, RGB = original handwriting colour
        rgba = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2BGRA)
        rgba[:, :, 3] = crop_mask
        ok, png = cv2.imencode(".png", rgba)
        if not ok:
            continue
        blocks.append(
            {
                "x": float(x0),
                "y": float(y0),
                "w": float(x1 - x0),
                "h": float(y1 - y0),
                "png": png.tobytes(),
                "crop_bgr": crop_bgr,
            }
        )
    # reading order: top-to-bottom, left-to-right
    blocks.sort(key=lambda b: (round(b["y"] / 40), b["x"]))
    return blocks
