"""Export each notebook sheet at its actual A4 dimensions."""

import io
import math
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.config import Settings
from app.models import Block, Lecture

PAGE_WIDTH = 794
PAGE_HEIGHT = 1123


def _draw_paper(pdf: canvas.Canvas, style: str) -> None:
    pdf.setStrokeColor(HexColor('#c9d6e8'))
    pdf.setLineWidth(.6 if style == 'grid' else 1)
    if style == 'lined':
        for y in range(32, PAGE_HEIGHT, 32):
            pdf.line(28, PAGE_HEIGHT - y, PAGE_WIDTH - 24, PAGE_HEIGHT - y)
    elif style == 'grid':
        for x in range(24, PAGE_WIDTH, 24):
            pdf.line(x, 0, x, PAGE_HEIGHT)
        for y in range(24, PAGE_HEIGHT, 24):
            pdf.line(0, PAGE_HEIGHT - y, PAGE_WIDTH, PAGE_HEIGHT - y)


def _draw_annotation(pdf: canvas.Canvas, block: Block) -> None:
    meta = block.meta or {}
    coordinates = meta.get('points', [])
    if len(coordinates) < 4 or len(coordinates) % 2:
        return
    points = [(coordinates[i], PAGE_HEIGHT - coordinates[i + 1]) for i in range(0, len(coordinates), 2)]
    try:
        color = HexColor(meta.get('color', '#1a1a1f'))
        width = max(1, min(30, float(meta.get('width', 3))))
    except (ValueError, TypeError):
        return
    pdf.setStrokeColor(color)
    pdf.setFillColor(color)
    pdf.setLineWidth(width)
    pdf.setLineCap(1)
    pdf.setLineJoin(1)
    tool = meta.get('tool')
    if tool in ('rectangle', 'ellipse'):
        x0, y0 = points[0]
        x1, y1 = points[-1]
        left, right = sorted((x0, x1))
        bottom, top = sorted((y0, y1))
        if tool == 'rectangle':
            pdf.rect(left, bottom, right - left, top - bottom, stroke=1, fill=0)
        else:
            pdf.ellipse(left, bottom, right, top, stroke=1, fill=0)
        return
    line = pdf.beginPath()
    line.moveTo(*points[0])
    for point in points[1:]:
        line.lineTo(*point)
    pdf.drawPath(line)
    if tool == 'arrow':
        x, y = points[-1]
        previous_x, previous_y = points[-2]
        length = math.hypot(x - previous_x, y - previous_y)
        if length:
            ux, uy = (x - previous_x) / length, (y - previous_y) / length
            size = max(10, width * 3)
            base_x, base_y = x - size * ux, y - size * uy
            arrow = pdf.beginPath()
            arrow.moveTo(x, y)
            arrow.lineTo(base_x - size * uy / 2, base_y + size * ux / 2)
            arrow.lineTo(base_x + size * uy / 2, base_y - size * ux / 2)
            arrow.close()
            pdf.drawPath(arrow, stroke=0, fill=1)


def export_notebook(settings: Settings, lecture: Lecture, blocks: list[Block]) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4, pageCompression=1)
    pdf.setTitle(lecture.title)
    pdf.setAuthor('Board Sync AI')
    root = Path(settings.storage_dir).resolve()

    for page in range(max(1, lecture.page_count)):
        pdf.saveState()
        # Match the coordinate system of the notebook's on-screen A4 sheets exactly.
        pdf.scale(A4[0] / PAGE_WIDTH, A4[1] / PAGE_HEIGHT)
        _draw_paper(pdf, lecture.paper_style)
        page_blocks = [block for block in blocks if block.page == page]
        for block in page_blocks:
            if block.block_type == 'annotation' or not block.png_path or block.w <= 0 or block.h <= 0:
                continue
            path = (root / block.png_path).resolve()
            if not path.is_relative_to(root) or not path.is_file():
                continue
            pdf.drawImage(str(path), block.x, PAGE_HEIGHT - block.y - block.h, width=block.w, height=block.h, mask='auto')
        for block in page_blocks:
            if block.block_type == 'annotation':
                _draw_annotation(pdf, block)
        pdf.restoreState()
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()
