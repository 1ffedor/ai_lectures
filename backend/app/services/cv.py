"""Computer-vision pipeline: board cleanup + handwriting block extraction.

No generative redrawing: handwriting is cut from the original pixels into
transparent PNG blocks so shapes and colours are preserved.

Pipeline:
  1. perspective correction (largest board quad, or caller-supplied corners)
  2. illumination normalisation (homomorphic-style: divide by blurred background)
  3. adaptive ink mask — works for light boards with dark chalk and dark boards
     with light chalk/ink; board colour is removed completely (alpha only carries
     the original stroke pixels)
  4. grouping of strokes into lines / formulas / drawings and cutting them out
     as BGRA PNGs (RGB = original pixels, A = ink confidence, background = 0)
"""

from __future__ import annotations

import cv2
import numpy as np

MIN_BLOCK_AREA = 900  # px^2
MAX_SIDE = 1800  # working resolution cap


# --------------------------------------------------------------------------- geometry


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
    max_w = int(max(w_a, w_b))
    max_h = int(max(h_a, h_b))
    if max_w < 80 or max_h < 80:
        return image
    dst = np.array(
        [[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]], dtype="float32"
    )
    m = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(image, m, (max_w, max_h))


def find_board_quad(image_bgr: np.ndarray) -> np.ndarray | None:
    """Find the largest 4-point contour, or fall back to the 'paper' threshold."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    gray = _downscale(gray, 900)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    img_area = gray.shape[0] * gray.shape[1]

    candidates: list[np.ndarray] = []
    for lo, hi in ((30, 90), (50, 150)):
        edges = cv2.Canny(blurred, lo, hi)
        edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=1)
        contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        candidates.extend(sorted(contours, key=cv2.contourArea, reverse=True)[:5])

    # board is often lighter than the frame: try the bright-region contour too
    _, bright = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(bright, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    candidates.extend(sorted(contours, key=cv2.contourArea, reverse=True)[:3])

    for c in candidates:
        area = cv2.contourArea(c)
        if area < 0.15 * img_area:
            continue
        peri = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.02 * peri, True)
        if len(approx) == 4:
            quad = approx.reshape(4, 2).astype("float32")
            # rescale to the original resolution
            ratio = image_bgr.shape[1] / gray.shape[1]
            return quad * ratio
    return None


def _downscale(img: np.ndarray, max_side: int) -> np.ndarray:
    h, w = img.shape[:2]
    m = max(h, w)
    if m <= max_side:
        return img
    k = max_side / m
    return cv2.resize(img, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA)


def straighten_board(image_bgr: np.ndarray, quad: np.ndarray | None = None) -> np.ndarray:
    """Perspective-correct the board. `quad` is optional 4x2 TL,TR,BR,BL in pixels."""
    if quad is not None and len(quad) == 4:
        try:
            return _perspective_warp(image_bgr, np.asarray(quad, dtype="float32"))
        except cv2.error:
            pass
    auto = find_board_quad(image_bgr)
    if auto is not None:
        return _perspective_warp(image_bgr, auto)
    return image_bgr.copy()


def rotate_image(image_bgr: np.ndarray, rotation: int) -> np.ndarray:
    """rotation in degrees, multiples of 90 (clockwise)."""
    r = int(round(rotation / 90.0)) * 90 % 360
    if r == 90:
        return cv2.rotate(image_bgr, cv2.ROTATE_90_CLOCKWISE)
    if r == 180:
        return cv2.rotate(image_bgr, cv2.ROTATE_180)
    if r == 270:
        return cv2.rotate(image_bgr, cv2.ROTATE_90_COUNTERCLOCKWISE)
    return image_bgr


# --------------------------------------------------------------------------- ink mask


def _normalise_illumination(gray: np.ndarray) -> np.ndarray:
    """Remove uneven lighting/shadows: divide by a heavily blurred background."""
    h, w = gray.shape
    k = max(31, (min(h, w) // 12) | 1)
    bg = cv2.GaussianBlur(gray, (0, 0), k / 4)
    bg = np.maximum(bg, 1)
    norm = (gray.astype(np.float32) / bg.astype(np.float32)) * 255.0
    return np.clip(norm, 0, 255).astype(np.uint8)


def _ink_mask(image_bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Ink mask (uint8 0/255) + original grey image used for masking.

    Adaptive: detects both dark-on-light and light-on-dark boards by checking
    which side of Otsu holds fewer pixels (the ink is the minority).
    """
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    norm = _normalise_illumination(gray)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    norm = clahe.apply(norm)
    blurred = cv2.GaussianBlur(norm, (3, 3), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    dark = 255 - binary
    light = binary
    # ink is the minority; also ignore specks by counting the majority area
    dark_ratio = float(np.count_nonzero(dark)) / dark.size
    if dark_ratio <= 0.5:
        mask = dark
    else:
        mask = light
    mask = _remove_frame(mask)
    # close gaps inside strokes, drop tiny specks (chalk dust / board texture)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    return mask, norm


def _remove_frame(mask: np.ndarray) -> np.ndarray:
    """Drop a thin ink frame that hugs the picture border (board frame,
    wet-erase residue line) and would otherwise merge everything into one blob."""
    h, w = mask.shape
    n_ink, ink_labels, ink_stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    out = mask.copy()
    removed = False
    for lbl in range(1, n_ink):
        x, y, bw, bh, area = ink_stats[lbl]
        comp = ink_labels == lbl
        touches = (
            comp[0, :].any()
            or comp[-1, :].any()
            or comp[:, 0].any()
            or comp[:, -1].any()
        )
        spans = bw >= 0.7 * w or bh >= 0.7 * h
        if touches and spans:
            out[comp] = 0
            removed = True
    if removed:
        # a frame is rare; re-run so leftover pieces of the frame go too
        return _remove_frame(out)
    return out


def clean_background(image_bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (clean_board_bgr, ink_mask). Background becomes pure white."""
    mask, _ = _ink_mask(image_bgr)
    # chroma-noise suppression on the ink: neutralise faint coloured smudge
    clean = np.full_like(image_bgr, 255)
    clean[mask > 0] = image_bgr[mask > 0]
    return clean, mask


# --------------------------------------------------------------------------- extraction


def _alpha_from_mask(mask: np.ndarray, orig: np.ndarray | None = None) -> np.ndarray:
    """Smooth alpha: softens antialiased edges without losing the stroke colour."""
    alpha = mask.astype(np.float32)
    if orig is not None:
        # keep a soft halo around strokes in the same hue direction
        k = np.ones((3, 3), np.uint8)
        dil = cv2.dilate(alpha, k)
        soft = cv2.GaussianBlur(dil, (3, 3), 0)
        alpha = np.maximum(alpha, soft * 0.55)
    return np.clip(alpha, 0, 255).astype(np.uint8)


def _encode_block(crop_bgr: np.ndarray, crop_mask: np.ndarray, orig_bgr: np.ndarray) -> bytes | None:
    """BGRA PNG: RGB = original stroke pixels, A = ink mask (background transparent)."""
    rgba = cv2.cvtColor(orig_bgr, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = _alpha_from_mask(crop_mask, orig_bgr)
    ok, png = cv2.imencode(".png", rgba, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    return png.tobytes() if ok else None


def extract_blocks(
    image_bgr: np.ndarray,
    min_area: int = MIN_BLOCK_AREA,
    quad: np.ndarray | None = None,
    rotation: int = 0,
    already_straightened: bool = False,
) -> list[dict]:
    """Cut handwriting regions into transparent PNG blocks.

    Returns list of dicts: {x, y, w, h, png, type}. Coordinates are in the
    straightened image's pixel space. `type` is a coarse guess
    (formula / drawing / handwriting) based on the region's geometry.
    """
    image_bgr = rotate_image(image_bgr, rotation)
    straight = image_bgr if already_straightened else straighten_board(image_bgr, quad)
    straight = _downscale(straight, MAX_SIDE)
    mask, norm = _ink_mask(straight)

    # merge strokes of the same line/word/formula into one region
    h, w = mask.shape
    kw = max(25, int(w * 0.045))
    kh = max(9, int(h * 0.014))
    grouped = cv2.dilate(mask, np.ones((kh, kw), np.uint8), iterations=1)
    # connect horizontally first (a line of writing) then vertically (multi-line)
    grouped = cv2.dilate(grouped, np.ones((1, max(9, kw // 2)), np.uint8), iterations=1)
    contours, _ = cv2.findContours(grouped, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    blocks: list[dict] = []
    for c in contours:
        x, y, bw, bh = cv2.boundingRect(c)
        if bw * bh < min_area:
            continue
        # try tightening the region to the actual ink; keep the dilated box
        # only when the strokes are scattered (drawing, formula with gaps)
        sub = mask[y:y + bh, x:x + bw]
        ys, xs = np.nonzero(sub)
        if len(xs) and len(ys) > 30:
            tx0, tx1 = int(xs.min()), int(xs.max()) + 1
            ty0, ty1 = int(ys.min()), int(ys.max()) + 1
            tight_w, tight_h = tx1 - tx0, ty1 - ty0
            if tight_w * tight_h < 0.55 * bw * bh:
                x, y, bw, bh = x + tx0, y + ty0, tight_w, tight_h
        pad = 3
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)
        crop_mask = mask[y0:y1, x0:x1]
        ink_pixels = int(np.count_nonzero(crop_mask))
        if ink_pixels < 20:
            continue
        crop_bgr = straight[y0:y1, x0:x1]
        png = _encode_block(crop_bgr, crop_mask, crop_bgr)
        if not png:
            continue
        blocks.append(
            {
                "x": float(x0),
                "y": float(y0),
                "w": float(x1 - x0),
                "h": float(y1 - y0),
                "png": png,
                "type": _guess_type(bw, bh, ink_pixels),
                "ink": ink_pixels,
            }
        )
    blocks.sort(key=lambda b: (round(b["y"] / 40), b["x"]))
    return blocks


def _guess_type(w: int, h: int, ink: int) -> str:
    aspect = w / max(1, h)
    density = ink / max(1, w * h)
    if aspect > 2.5 and density < 0.35:
        return "formula"
    if aspect < 1.2 and h > 120 and density < 0.25:
        return "drawing"
    return "handwriting"


def extract_regions(image: np.ndarray, mask: np.ndarray, regions: list[dict], hints: list[dict]) -> list[dict]:
    """Cut the model's normalized semantic regions from the unchanged board pixels."""
    height, width = mask.shape
    boxes = []
    for region in regions:
        try:
            x0, y0, x1, y1 = [float(value) for value in region["bbox"]]
            x0, x1 = [int(np.clip(value, 0, 1000) * width / 1000) for value in (x0, x1)]
            y0, y1 = [int(np.clip(value, 0, 1000) * height / 1000) for value in (y0, y1)]
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        if x1 - x0 < 8 or y1 - y0 < 8:
            continue
        boxes.append((x0, y0, x1, y1, region))

    blocks = []
    for x0, y0, x1, y1, region in boxes:
        # Vision coordinates are approximate. Expand horizontally to nearby CV ink,
        # while keeping the model's boundaries between separate rows/columns.
        left, right = x0, x1
        for hint in hints:
            hx0, hy0 = int(hint["x"]), int(hint["y"])
            hx1, hy1 = hx0 + int(hint["w"]), hy0 + int(hint["h"])
            overlap_x = min(x1, hx1) - max(x0, hx0)
            overlap_y = min(y1, hy1) - max(y0, hy0)
            if overlap_x > 0.2 * min(x1 - x0, hx1 - hx0) and overlap_y > 0.2 * min(y1 - y0, hy1 - hy0):
                left, right = min(left, hx0), max(right, hx1)
        for ox0, oy0, ox1, oy1, _ in boxes:
            if min(y1, oy1) - max(y0, oy0) <= 0.15 * min(y1 - y0, oy1 - oy0):
                continue
            if ox0 >= x1:
                right = min(right, ox0)
            if ox1 <= x0:
                left = max(left, ox1)
        x0, x1 = max(0, left), min(width, right)
        crop = image[y0:y1, x0:x1]
        crop_mask = mask[y0:y1, x0:x1]
        if not np.any(crop_mask):
            continue
        png = _encode_block(crop, crop_mask, crop)
        if not png:
            continue
        text = str(region.get("text") or "")
        block_type = region.get("type", "handwriting")
        if block_type not in ("handwriting", "formula", "drawing"):
            block_type = "handwriting"
        blocks.append({"x": float(x0), "y": float(y0), "w": float(x1 - x0),
                       "h": float(y1 - y0), "png": png, "type": block_type,
                       "ocr_text": text, "semantic": text})
    return blocks


def block_fingerprint(png: bytes) -> str:
    import hashlib

    return hashlib.sha1(png).hexdigest()[:16]
