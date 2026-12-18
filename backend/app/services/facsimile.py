"""Preserve every written stroke and diagram from a photograph on white paper."""

import cv2
import numpy as np


def _content_crop(image: np.ndarray, bbox: list | None) -> np.ndarray:
    height, width = image.shape[:2]
    try:
        x0, y0, x1, y1 = [float(v) / 1000 for v in bbox]
        if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
            return image
        # Keep a generous border so arrows and labels near an approximate AI box survive.
        margin = .055
        left, top = int(max(0, x0 - margin) * width), int(max(0, y0 - margin) * height)
        right, bottom = int(min(1, x1 + margin) * width), int(min(1, y1 + margin) * height)
        if right - left < 80 or bottom - top < 80:
            return image
        return image[top:bottom, left:right]
    except (TypeError, ValueError):
        return image


def board_safe_crop(image: np.ndarray, bbox: list | None) -> np.ndarray:
    """Prefer the full physical green board; otherwise use the model's generous crop."""
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    green = cv2.inRange(hsv, (32, 25, 30), (100, 255, 235))
    height, width = green.shape
    k = max(5, int(min(height, width) * .02) | 1)
    green = cv2.morphologyEx(green, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    contours, _ = cv2.findContours(green, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if contours:
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) > height * width * .28:
            x, y, w, h = cv2.boundingRect(contour)
            # A large colored board may have a slanted frame; crop to the written area
            # inside it when a model box is available, not the surrounding room.
            padded = _content_crop(image, bbox)
            if padded.shape != image.shape:
                return padded
            return image[y:y+h, x:x+w]
    return _content_crop(image, bbox)


def clean_facsimile(image: np.ndarray) -> np.ndarray:
    """Normalize illumination, converting light chalk into dark ink without redrawing."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
    sigma = max(5, min(gray.shape) / 55)
    background = cv2.GaussianBlur(gray, (0, 0), sigma)
    dark_board = np.median(gray) < 145
    contrast = gray - background if dark_board else background - gray
    # Soft threshold keeps antialiasing and thin strokes while reducing texture.
    strength = np.clip((contrast - 4.0) * 5.0, 0, 255).astype(np.uint8)
    if dark_board:
        clean = np.repeat((255 - strength)[:, :, None], 3, axis=2)
        # A green chalkboard has a distinct color. Exclude the wall and metal frame,
        # but close small gaps in the mask so chalk strokes stay visible.
        hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
        surface = cv2.inRange(hsv, (32, 25, 30), (100, 255, 235))
        if np.count_nonzero(surface) > surface.size * .35:
            kernel = np.ones((13, 13), np.uint8)
            surface = cv2.morphologyEx(surface, cv2.MORPH_CLOSE, kernel)
            clean[surface == 0] = 255
    else:
        # Preserve colored pen/marker strokes on light paper.
        ratio = np.clip(255 / np.maximum(background, 1), 0, 3)
        corrected = np.clip(image.astype(np.float32) * ratio[:, :, None], 0, 255)
        alpha = strength.astype(np.float32)[:, :, None] / 255
        clean = (255 * (1 - alpha) + corrected * alpha).astype(np.uint8)
    return clean


def page_blocks(image: np.ndarray, description: str = '') -> list[dict]:
    """Split long scans across A4 content areas, preferring gaps between ink rows."""
    height, width = image.shape[:2]
    # A4 useful width 682px and height 987px at the notebook's 0.62 scale.
    scale = 1050 / width
    if scale != 1:
        interpolation = cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC
        image = cv2.resize(image, (1050, max(1, round(height * scale))), interpolation=interpolation)
    height, width = image.shape[:2]
    max_height = max(1, round(width * 987 / 652))
    blocks = []
    top = 0
    while top < height:
        bottom = min(height, top + max_height)
        if bottom < height:
            # Prefer a whitespace band without splitting a connected drawing.
            search = max(top + max_height * 3 // 4, bottom - 120)
            ink_per_row = (image[search:bottom].min(axis=2) < 215).mean(axis=1)
            if len(ink_per_row):
                bottom = search + int(np.argmin(ink_per_row)) + 1
        part = image[top:bottom]
        ok, png = cv2.imencode('.png', part)
        if ok:
            blocks.append({'x': 0.0, 'y': float(top), 'w': float(width), 'h': float(len(part)),
                           'png': png.tobytes(), 'type': 'facsimile',
                           'ocr_text': description if not blocks else '', 'semantic': description if not blocks else ''})
        top = bottom
    return blocks


def remove_repeated_regions(image: np.ndarray, references: list[np.ndarray]) -> tuple[np.ndarray | None, int]:
    """Align previously stored visual notes and remove verified repeated ink.

    Feature matching handles a close-up followed by a wider photograph and changes in
    perspective. Unmatched substantial marks inside the overlap are retained.
    """
    if not references:
        return image, 0
    sift = cv2.SIFT_create(nfeatures=6000)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    points, descriptors = sift.detectAndCompute(gray, None)
    if descriptors is None or len(points) < 14:
        return image, 0
    output = image.copy()
    height, width = gray.shape
    removed = 0
    for reference in references:
        old_gray = cv2.cvtColor(reference, cv2.COLOR_BGR2GRAY)
        old_points, old_descriptors = sift.detectAndCompute(old_gray, None)
        if old_descriptors is None or len(old_points) < 14:
            continue
        pairs = cv2.BFMatcher().knnMatch(old_descriptors, descriptors, k=2)
        matches = [pair[0] for pair in pairs if len(pair) == 2 and pair[0].distance < .75 * pair[1].distance]
        if len(matches) < 14:
            continue
        source = np.float32([old_points[m.queryIdx].pt for m in matches])
        target = np.float32([points[m.trainIdx].pt for m in matches])
        transform, inliers = cv2.findHomography(source, target, cv2.RANSAC, 4)
        if transform is None or inliers is None or inliers.sum() < max(14, len(matches) * .35):
            continue
        corners = np.float32([[[0, 0], [old_gray.shape[1], 0], [old_gray.shape[1], old_gray.shape[0]], [0, old_gray.shape[0]]]])
        polygon = cv2.perspectiveTransform(corners, transform)[0]
        if not np.isfinite(polygon).all() or not cv2.isContourConvex(polygon.astype(np.float32)):
            continue
        if cv2.contourArea(polygon) < width * height * .02:
            continue
        support = cv2.warpPerspective(np.ones(old_gray.shape, np.uint8), transform, (width, height)) > 0
        old_ink = cv2.warpPerspective((old_gray < 190).astype(np.uint8), transform, (width, height))
        tolerance = max(5, int(min(width, height) * .018) | 1)
        nearby = cv2.dilate(old_ink, np.ones((tolerance, tolerance), np.uint8)) > 0
        current_ink = cv2.cvtColor(output, cv2.COLOR_BGR2GRAY) < 190
        overlap = current_ink & support
        if overlap.sum() < 80 or (overlap & nearby).sum() / overlap.sum() < .60:
            continue

        # Ignore frame artifacts at the very edge of the old photo. Inside it,
        # leave independent new strokes whose components do not match previous ink.
        edge = max(9, int(min(width, height) * .035) | 1)
        interior = cv2.erode(support.astype(np.uint8), np.ones((edge, edge), np.uint8)) > 0
        count, labels, stats, _ = cv2.connectedComponentsWithStats(overlap.astype(np.uint8))
        keep = np.zeros_like(support)
        for index in range(1, count):
            if stats[index, cv2.CC_STAT_AREA] < 18:
                continue
            component = labels == index
            if np.mean(nearby[component]) < .2 and np.mean(interior[component]) > .8:
                keep |= component
        keep = cv2.dilate(keep.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        output[support & ~keep] = 255
        removed += 1
    if not removed:
        return image, 0

    # Trim the now empty duplicate region, ignoring isolated dust and frame fragments.
    remaining = cv2.cvtColor(output, cv2.COLOR_BGR2GRAY) < 190
    count, labels, stats, _ = cv2.connectedComponentsWithStats(remaining.astype(np.uint8))
    valid = np.zeros_like(remaining)
    minimum_component = max(12, int(width * height * .00012))
    for index in range(1, count):
        if stats[index, cv2.CC_STAT_AREA] >= minimum_component:
            valid |= labels == index
    ys, xs = np.nonzero(valid)
    if len(xs) < 60:
        return None, removed
    pad = 12
    return output[max(0, ys.min() - pad):min(height, ys.max() + pad + 1),
                  max(0, xs.min() - pad):min(width, xs.max() + pad + 1)], removed
