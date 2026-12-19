import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Stage, Layer, Image as KonvaImage, Group, Rect, Transformer, Line, Arrow, Ellipse, Text as KonvaText } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PAGE_W, PAGE_H } from './PaperBackground'

export type ViewStyle = 'handwriting' | 'text' | 'mixed'
export type DrawTool = 'select' | 'pen' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'eraser' | 'region'
export type Drawing = { page: number; tool: Exclude<DrawTool, 'select' | 'eraser' | 'region'>; color: string; width: number; points: number[] }
export type ChatRegion = { page: number; image: string; bounds?: { x: number; y: number; w: number; h: number } }
export type SelectedRegion = { page: number; x: number; y: number; w: number; h: number; image: string }
export type ZoomMode = 'fit' | 'width' | '100'
type RegionDraft = { page: number; start: [number, number]; end: [number, number] }
type Props = {
  blocks: Block[]
  paperStyle: string
  page: number
  pageCount: number
  onPageChange?: (page: number) => void
  zoom: number
  viewStyle?: ViewStyle
  selectedId?: string | null
  selectedIds?: string[]
  onSelect?: (id: string | null) => void
  onMultiSelect?: (ids: string[]) => void
  onMoveBlock?: (id: string, x: number, y: number) => void
  onMoveBlocks?: (moves: { id: string; x: number; y: number }[]) => void
  onResizeBlock?: (id: string, w: number, h: number) => void
  tool?: DrawTool
  color?: string
  strokeWidth?: number
  onDraw?: (drawing: Drawing) => void
  onErase?: (id: string) => void
  onRegionError?: (message: string) => void
  /** A rectangular region dragged by the user: next step (question or trainer) is up to the page. */
  onTrainerRegion?: (region: SelectedRegion) => void
  /** Expanded trainer block: renders its generated app in a panel over the board. */
  inlineTrainer?: ReactNode
  zoomMode?: ZoomMode | null
  onWheelZoom?: (direction: 1 | -1) => void
}

export function regionBounds(region: RegionDraft) {
  return { x: Math.min(region.start[0], region.end[0]), y: Math.min(region.start[1], region.end[1]),
    width: Math.abs(region.end[0] - region.start[0]), height: Math.abs(region.end[1] - region.start[1]) }
}

function DrawingShape({ drawing, selected = false }: { drawing: Drawing; selected?: boolean }) {
  const { points, color, width, tool } = drawing
  const x = Math.min(points[0], points[2]), y = Math.min(points[1], points[3])
  const w = Math.abs(points[2] - points[0]), h = Math.abs(points[3] - points[1])
  const stroke = selected ? '#2a63f6' : color
  const common = { stroke, strokeWidth: width, hitStrokeWidth: Math.max(12, width), lineCap: 'round' as const, lineJoin: 'round' as const }
  if (tool === 'rectangle') return <Rect x={x} y={y} width={w} height={h} {...common} />
  if (tool === 'ellipse') return <Ellipse x={x + w / 2} y={y + h / 2} radiusX={w / 2} radiusY={h / 2} {...common} />
  if (tool === 'arrow') return <Arrow points={points} fill={stroke} pointerLength={Math.max(10, width * 3)} pointerWidth={Math.max(10, width * 3)} {...common} />
  return <Line points={points} {...common} />
}

function blockText(block: Block): string {
  return (block.ocr_text || block.semantic || '').trim()
}

/** Renders a block as typed text (ocr/semantic) instead of the handwriting image. */
function TextBlockNode({
  block,
  selected,
  text,
  onSelect,
  onMove,
  onResize,
}: {
  block: Block
  selected: boolean
  text: string
  onSelect?: (id: string | null) => void
  onMove?: (id: string, x: number, y: number) => void
  onResize?: (id: string, w: number, h: number) => void
}) {
  const groupRef = useRef<Konva.Group>(null)
  const trRef = useRef<Konva.Transformer>(null)

  useEffect(() => {
    if (!trRef.current) return
    trRef.current.nodes(selected && groupRef.current ? [groupRef.current] : [])
    trRef.current.getLayer()?.batchDraw()
  }, [selected])

  const fontSize = Math.max(16, Math.min(28, Math.round(block.h * 0.42)))

  return (
    <>
      <Group
        ref={groupRef}
        x={block.x}
        y={block.y}
        draggable={Boolean(onMove)}
        onClick={() => onSelect?.(block.id)}
        onTap={() => onSelect?.(block.id)}
        onDragEnd={(e) => onMove?.(block.id, Math.round(e.target.x()), Math.round(e.target.y()))}
        onTransformEnd={(e) => {
          const node = e.target
          const scaleX = node.scaleX()
          node.scaleX(1)
          node.scaleY(1)
          onResize?.(block.id, Math.max(40, Math.round(block.w * scaleX)), block.h)
        }}
      >
        <Rect width={block.w} height={block.h} fill="#ffffff" stroke={selected ? '#2a63f6' : '#cfdfff'} strokeWidth={1} dash={selected ? undefined : [4, 4]} cornerRadius={4} />
        <KonvaText
          text={text}
          x={6}
          y={4}
          width={Math.max(8, block.w - 12)}
          height={Math.max(8, block.h - 8)}
          fontSize={fontSize}
          fontFamily="Golos Text, Segoe UI, sans-serif"
          fill="#1a1a1f"
          wrap="word"
          ellipsis
        />
      </Group>
      {selected && (
        <Transformer
          ref={trRef}
          rotateEnabled={false}
          borderStroke="#2a63f6"
          borderDash={[4, 3]}
          anchorSize={7}
          boundBoxFunc={(oldBox, newBox) => (newBox.width < 16 || newBox.height < 16 ? oldBox : newBox)}
        />
      )}
    </>
  )
}

function BlockNode({
  block,
  selected,
  viewStyle = 'handwriting',
  onSelect,
  onMove,
  onResize,
}: {
  block: Block
  selected: boolean
  viewStyle?: ViewStyle
  onSelect?: (id: string | null) => void
  onMove?: (id: string, x: number, y: number) => void
  onResize?: (id: string, w: number, h: number) => void
}) {
  const [img] = useImage(blockFileUrl(block.png_path), 'anonymous')
  const groupRef = useRef<Konva.Group>(null)
  const trRef = useRef<Konva.Transformer>(null)
  const text = blockText(block)

  // Decide whether to render as typed text or the original handwriting image.
  // In 'mixed' mode only blocks that are clearly text/diagrams with OCR become text;
  // drawings stay as the original image.
  const isDrawing = block.block_type === 'drawing' || block.block_type === 'diagram' || block.block_type === 'figure'
  const renderAsText =
    text.length > 0 &&
    (viewStyle === 'text' || (viewStyle === 'mixed' && !isDrawing))

  useEffect(() => {
    if (!trRef.current) return
    if (selected && groupRef.current) {
      trRef.current.nodes([groupRef.current])
    } else {
      trRef.current.nodes([])
    }
    trRef.current.getLayer()?.batchDraw()
  }, [selected, img])

  if (renderAsText) {
    return (
      <TextBlockNode
        block={block}
        selected={selected}
        text={text}
        onSelect={onSelect}
        onMove={onMove}
        onResize={onResize}
      />
    )
  }

  if (!img) {
    return (
      <Group
        x={block.x}
        y={block.y}
        onClick={() => onSelect?.(block.id)}
      >
        <Rect width={block.w} height={block.h} stroke="#cfdfff" dash={[4, 4]} />
      </Group>
    )
  }

  const aspect = img.width ? img.width / img.height : block.w / Math.max(1, block.h)

  return (
    <>
      <Group
        ref={groupRef}
        x={block.x}
        y={block.y}
        draggable={Boolean(onMove)}
        onClick={() => onSelect?.(block.id)}
        onTap={() => onSelect?.(block.id)}
        onDragEnd={(e) => {
          onMove?.(block.id, Math.round(e.target.x()), Math.round(e.target.y()))
        }}
        onTransformEnd={(e) => {
          const node = e.target
          const newW = Math.max(16, Math.round(node.scaleX() * block.w))
          const newH = Math.max(16, Math.round((newW / aspect) * 1))
          node.scaleX(1)
          node.scaleY(1)
          onResize?.(block.id, newW, newH)
        }}
      >
        <KonvaImage image={img} width={block.w} height={block.h} />
      </Group>
      {selected && (
        <Transformer
          ref={trRef}
          keepRatio
          rotateEnabled={false}
          borderStroke="#2a63f6"
          borderDash={[4, 3]}
          anchorSize={7}
          boundBoxFunc={(oldBox, newBox) => (newBox.width < 16 || newBox.height < 16 ? oldBox : newBox)}
        />
      )}
    </>
  )
}

function TrainerBlockNode({
  block,
  selected,
  onSelect,
  onMove,
  onResize,
  onOpen,
}: {
  block: Block
  selected: boolean
  onSelect?: (id: string | null) => void
  onMove?: (id: string, x: number, y: number) => void
  onResize?: (id: string, w: number, h: number) => void
  onOpen?: (trainerId: string) => void
}) {
  const groupRef = useRef<Konva.Group>(null)
  const trRef = useRef<Konva.Transformer>(null)
  const trainerId = typeof block.meta.trainer_id === 'string' ? block.meta.trainer_id : ''
  const title = typeof block.meta.title === 'string' && block.meta.title ? block.meta.title : (block.semantic || 'Тренажёр')
  const kind = typeof block.meta.kind === 'string' ? block.meta.kind : 'test'
  // Whether the generated app already exists; a freshly created widget is still generating.
  const ready = block.meta.status === 'ready' || Boolean(block.meta.ready)

  useEffect(() => {
    if (!trRef.current) return
    trRef.current.nodes(selected && groupRef.current ? [groupRef.current] : [])
    trRef.current.getLayer()?.batchDraw()
  }, [selected])

  return (
    <>
      <Group
        ref={groupRef}
        x={block.x}
        y={block.y}
        draggable={Boolean(onMove)}
        onClick={() => onSelect?.(block.id)}
        onTap={() => onSelect?.(block.id)}
        onDblClick={() => trainerId && onOpen?.(trainerId)}
        onDblTap={() => trainerId && onOpen?.(trainerId)}
        onDragEnd={(e) => onMove?.(block.id, Math.round(e.target.x()), Math.round(e.target.y()))}
        onTransformEnd={(e) => {
          const node = e.target
          const sx = node.scaleX()
          const sy = node.scaleY()
          node.scaleX(1)
          node.scaleY(1)
          onResize?.(block.id, Math.max(40, Math.round(block.w * sx)), Math.max(40, Math.round(block.h * sy)))
        }}
      >
        <Rect name="trainer-widget" width={block.w} height={block.h} fill="#eef3ff" stroke={selected ? '#2a63f6' : '#93aef5'} strokeWidth={selected ? 2 : 1.5} cornerRadius={8} dash={selected ? undefined : [6, 4]} />
        <Rect x={8} y={8} width={Math.min(120, Math.max(60, block.w - 16))} height={20} fill="#2a63f6" cornerRadius={10} />
        <KonvaText text="Тренажёр" x={14} y={12} fontSize={11} fontStyle="bold" fill="#ffffff" />
        <KonvaText text={title} x={10} y={36} width={Math.max(8, block.w - 20)} height={Math.max(8, block.h - 44)} fontSize={Math.max(13, Math.min(20, Math.round(block.h * 0.18)))}
          fontFamily="Golos Text, Segoe UI, sans-serif" fill="#1a1a1f" wrap="word" ellipsis />
        <KonvaText text={ready
          ? (kind === 'simulation' ? 'Интерактивная модель · откроется на доске' : kind === 'scheme' ? 'Схема · откроется на доске' : 'Тест · откроется на доске')
          : 'генерируется… · откроется на доске'}
          x={10} y={Math.max(30, block.h - 20)} width={Math.max(8, block.w - 20)} fontSize={10} fill={ready ? '#475569' : '#2a63f6'} ellipsis />
      </Group>
      {selected && (
        <Transformer
          ref={trRef}
          rotateEnabled={false}
          borderStroke="#2a63f6"
          borderDash={[4, 3]}
          anchorSize={7}
          boundBoxFunc={(oldBox, newBox) => (newBox.width < 40 || newBox.height < 40 ? oldBox : newBox)}
        />
      )}
    </>
  )
}

type View = { x: number; y: number; w: number; h: number }

/** Infinite notebook paper: white field with lined/grid lines over the visible world rect. */
function InfinitePaper({ paperStyle, view }: { paperStyle: string; view: View }) {
  const lineColor = '#c9d6e8'
  const lineStep = 32
  const gridStep = 24
  const lines: ReactNode[] = []
  if (paperStyle === 'lined') {
    const first = Math.floor(view.y / lineStep)
    const last = Math.ceil((view.y + view.h) / lineStep)
    for (let i = first; i <= last; i++) {
      const y = i * lineStep
      if (y <= 0) continue
      lines.push(<Line key={`l-${i}`} points={[view.x, y, view.x + view.w, y]} stroke={lineColor} strokeWidth={1} listening={false} />)
    }
  }
  if (paperStyle === 'grid') {
    const firstX = Math.floor(view.x / gridStep)
    const lastX = Math.ceil((view.x + view.w) / gridStep)
    for (let i = firstX; i <= lastX; i++) {
      const x = i * gridStep
      lines.push(<Line key={`vx-${i}`} points={[x, view.y, x, view.y + view.h]} stroke={lineColor} strokeWidth={0.6} listening={false} />)
    }
    const firstY = Math.floor(view.y / gridStep)
    const lastY = Math.ceil((view.y + view.h) / gridStep)
    for (let i = firstY; i <= lastY; i++) {
      const y = i * gridStep
      lines.push(<Line key={`hy-${i}`} points={[view.x, y, view.x + view.w, y]} stroke={lineColor} strokeWidth={0.6} listening={false} />)
    }
  }
  return (
    <>
      <Rect x={view.x} y={view.y} width={view.w} height={view.h} fill="#ffffff" listening={false} />
      {lines}
    </>
  )
}
export function NotebookCanvas({
  blocks,
  paperStyle,
  page,
  pageCount,
  onPageChange,
  zoom,
  viewStyle = 'handwriting',
  selectedId,
  selectedIds,
  onSelect,
  onMultiSelect,
  onMoveBlock,
  onResizeBlock,
  tool = 'select',
  color = '#1a1a1f',
  strokeWidth = 3,
  onDraw,
  onErase,
  onRegionError,
  onTrainerRegion,
  inlineTrainer,
  zoomMode = null,
  onWheelZoom,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const draftRef = useRef<Drawing | null>(null)
  const [draft, setDraft] = useState<Drawing | null>(null)
  const regionRef = useRef<RegionDraft | null>(null)
  const regionStage = useRef<Konva.Stage | null>(null)
  const [region, setRegion] = useState<RegionDraft | null>(null)
  const [marquee, setMarquee] = useState<{ page: number; start: [number, number]; end: [number, number] } | null>(null)
  const marqueeRef = useRef<{ page: number; start: [number, number]; end: [number, number] } | null>(null)
  const [pan, setPanState] = useState({ x: 0, y: 0 })
  // Latest pan kept in a ref so pointer/wheel handlers (and the auto-pan loop) read it
  // without stale closures; state still drives the render.
  const panRef = useRef(pan)
  const setPan = (next: { x: number; y: number }) => { panRef.current = next; setPanState(next) }
  const [panning, setPanning] = useState(false)
  const autoPan = useRef<{ raf: number | null; dx: number; dy: number }>({ raf: null, dx: 0, dy: 0 })

  // Zoom is expressed relative to the "fit width" base: at zoom=1 the page fits the
  // viewport width; "100%" means one page pixel per CSS pixel; "fit" also fits the page height.
  // Kept as pure functions of the (integer) zoom state so scale never accumulates float error.
  const scaleBase = zoomMode === 'fit'
    ? Math.max(0.25, Math.min((size.w - 32) / PAGE_W, (window.innerHeight - 140) / PAGE_H))
    : zoomMode === '100' ? 1 : Math.max(0.25, Math.min(1, (size.w - 32) / PAGE_W))
  const scale = zoomMode === 'fit' || zoomMode === '100' ? scaleBase : scaleBase * zoom
  const selectedSet = new Set(selectedIds ?? (selectedId ? [selectedId] : []))

  // Measure the visible workspace: the drawing field fills the whole gray zone.
  useEffect(() => {
    const measure = () => {
      const el = containerRef.current
      setSize({ w: el?.clientWidth || window.innerWidth, h: el?.clientHeight || window.innerHeight })
    }
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (containerRef.current) observer?.observe(containerRef.current)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [])

  // Center the first page in the visible area on mount.
  const centeredOnce = useRef(false)
  useEffect(() => {
    if (centeredOnce.current || size.w === 0) return
    centeredOnce.current = true
    setPan({ x: Math.round((size.w - PAGE_W * scale) / 2), y: 16 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w])

  // Keep the world point under the viewport center when zoom changes (wheel/buttons).
  const lastScale = useRef(scale)
  useEffect(() => {
    const prev = lastScale.current
    if (prev === scale) return
    lastScale.current = scale
    const p = panRef.current
    const cx = (size.w / 2 - p.x) / prev
    const cy = (size.h / 2 - p.y) / prev
    setPan({ x: Math.round(size.w / 2 - cx * scale), y: Math.round(size.h / 2 - cy * scale) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale])

  // Page switching from the footer / PageUp/PageDown pans to that page's top.
  const lastPage = useRef(page)
  useEffect(() => {
    if (lastPage.current === page) return
    lastPage.current = page
    setPan({ x: panRef.current.x, y: Math.round(16 - page * PAGE_H * scale) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  function reportVisiblePage(p: { x: number; y: number }) {
    if (!onPageChange || pageCount <= 1) return
    const centerY = (size.h / 2 - p.y) / scale
    const next = Math.max(0, Math.min(pageCount - 1, Math.floor(centerY / PAGE_H)))
    if (next !== page) onPageChange(next)
  }

  // Pan with the wheel/trackpad (no Ctrl). Ctrl/⌘ + wheel (and pinch) zooms the board.
  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        onWheelZoom?.(event.deltaY < 0 ? 1 : -1)
        return
      }
      event.preventDefault()
      const dx = event.shiftKey ? event.deltaY : event.deltaX
      const dy = event.shiftKey ? 0 : event.deltaY
      const next = { x: panRef.current.x - dx, y: panRef.current.y - dy }
      setPan(next)
      reportVisiblePage(next)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onWheelZoom, onPageChange, pageCount, page, size.h, scale])

  // Space+drag / middle-button drag pans the field.
  const panDrag = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null)
  const spaceHeld = useRef(false)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (e.code === 'Space' && !target?.closest('input, textarea, select, [contenteditable="true"]')) spaceHeld.current = true
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceHeld.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  function startPan(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button === 1 || (event.button === 0 && spaceHeld.current)) {
      event.preventDefault()
      panDrag.current = { startX: event.clientX, startY: event.clientY, panX: pan.x, panY: pan.y }
      setPanning(true)
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
  }
  function movePan(event: React.PointerEvent<HTMLDivElement>) {
    const d = panDrag.current
    if (!d) return
    setPan({ x: d.panX + (event.clientX - d.startX), y: d.panY + (event.clientY - d.startY) })
  }
  function endPan(event: React.PointerEvent<HTMLDivElement>) {
    if (panDrag.current) {
      panDrag.current = null
      setPanning(false)
      try { event.currentTarget.releasePointerCapture?.(event.pointerId) } catch { /* ignore */ }
    }
  }

  function stopAutoPan() {
    if (autoPan.current.raf !== null) cancelAnimationFrame(autoPan.current.raf)
    autoPan.current = { raf: null, dx: 0, dy: 0 }
  }

  function startAutoPan() {
    if (autoPan.current.raf !== null) return
    function tick() {
      const state = autoPan.current
      if (state.dx === 0 && state.dy === 0) {
        state.raf = null
        return
      }
      setPan({ x: panRef.current.x + state.dx, y: panRef.current.y + state.dy })
      state.raf = requestAnimationFrame(tick)
    }
    autoPan.current.raf = requestAnimationFrame(tick)
  }

  function updateEdgeAutoPan(evt: PointerEvent) {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const edge = 48
    let dx = 0
    let dy = 0
    if (evt.clientX > rect.right - edge) dx = -14
    else if (evt.clientX < rect.left + edge) dx = 14
    if (evt.clientY > rect.bottom - edge) dy = -14
    else if (evt.clientY < rect.top + edge) dy = 14
    autoPan.current.dx = dx
    autoPan.current.dy = dy
    if (dx || dy) startAutoPan()
    else stopAutoPan()
  }

  // Pointer position in world coordinates (the camera pan + scale applied).
  function point(event: Konva.KonvaEventObject<PointerEvent>): [number, number] | null {
    const position = event.target.getStage()?.getPointerPosition()
    if (!position) return null
    return [(position.x - pan.x) / scale, (position.y - pan.y) / scale]
  }

  // The legacy `page` on a drawing/marquee is derived from the world Y so the data
  // model (blocks attached to a page) stays intact on the infinite board.
  function pageOfWorldY(worldY: number): number {
    return Math.max(0, Math.min(pageCount - 1, Math.floor(worldY / PAGE_H)))
  }

  function startDrawing(event: Konva.KonvaEventObject<PointerEvent>, index: number) {
    if (tool === 'eraser' || event.evt.button > 0) return
    const p = point(event)
    if (!p) return
    if (tool === 'select') {
      // Empty-canvas drag draws a marquee for multi-selection.
      const stage = event.target.getStage()
      if (stage && event.target === stage && onMultiSelect) {
        const next = { page: pageOfWorldY(p[1]), start: p, end: p }
        marqueeRef.current = next
        setMarquee(next)
      }
      return
    }
    onSelect?.(null)
    if (tool === 'region') {
      const next = { page: pageOfWorldY(p[1]), start: p, end: p }
      regionRef.current = next
      regionStage.current = event.target.getStage()
      setRegion(next)
      return
    }
    const next = { page: index, tool, color, width: strokeWidth, points: [...p, ...p] }
    draftRef.current = next
    setDraft(next)
    updateEdgeAutoPan(event.evt as PointerEvent)
  }

  function moveDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
    const current = draftRef.current
    const p = point(event)
    if (marqueeRef.current && p) {
      const next = { ...marqueeRef.current, end: p }
      marqueeRef.current = next
      setMarquee(next)
      return
    }
    if (regionRef.current && p) {
      const next = { ...regionRef.current, end: p }
      regionRef.current = next
      setRegion(next)
      return
    }
    if (!current || !p) return
    const points = current.tool === 'pen' ? [...current.points, ...p] : [...current.points.slice(0, 2), ...p]
    const next = { ...current, points }
    draftRef.current = next
    setDraft(next)
    updateEdgeAutoPan(event.evt as PointerEvent)
  }

  function finishDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
    stopAutoPan()
    const currentMarquee = marqueeRef.current
    if (currentMarquee) {
      const finalPoint = point(event)
      const bounds = regionBounds(finalPoint ? { ...currentMarquee, end: finalPoint } : currentMarquee)
      marqueeRef.current = null
      setMarquee(null)
      const hit = blocks
        .filter((b) => b.block_type !== 'annotation')
        .filter((b) => b.x < bounds.x + bounds.width && b.x + b.w > bounds.x
          && b.page * PAGE_H + b.y < bounds.y + bounds.height && b.page * PAGE_H + b.y + b.h > bounds.y)
        .map((b) => b.id)
      if (bounds.width > 4 || bounds.height > 4) onMultiSelect?.(hit)
      return
    }
    const currentRegion = regionRef.current
    if (currentRegion) {
      const finalPoint = point(event)
      const bounds = regionBounds(finalPoint ? { ...currentRegion, end: finalPoint } : currentRegion)
      const stage = regionStage.current
      regionRef.current = null
      regionStage.current = null
      setRegion(null)
      if (!stage || bounds.width < 12 || bounds.height < 12) {
        onRegionError?.('Выделите прямоугольную область немного больше.')
        return
      }
      // The same rectangular marquee picks a region for both the AI chat and the inline
      // trainer, so the cropped image and its board coordinates are captured together.
      const overlay = stage.findOne('.chat-selection')
      let image = ''
      try {
        overlay?.hide()
        // Screen-space rect: world -> CSS px through the camera transform.
        const sx = bounds.x * scale + pan.x
        const sy = bounds.y * scale + pan.y
        const width = bounds.width * scale
        const height = bounds.height * scale
        image = stage.toDataURL({ x: sx, y: sy, width, height,
          pixelRatio: Math.min(4, 1500 / Math.max(width, height)), mimeType: 'image/jpeg', quality: 0.87 })
      } catch {
        onRegionError?.('Не удалось получить изображение. Попробуйте выделить область заново.')
        return
      } finally { overlay?.show() }
      const regionPage = pageOfWorldY(bounds.y + bounds.height / 2)
      const base = regionPage * PAGE_H
      // The infinite board lets the marquee cross the sheet edges, but the API stores
      // page-local coordinates strictly inside the page — clamp the region to the sheet.
      const regionX = Math.max(0, Math.min(PAGE_W, Math.round(bounds.x)))
      const regionY = Math.max(0, Math.min(PAGE_H, Math.round(bounds.y - base)))
      const regionW = Math.max(0, Math.min(PAGE_W - regionX, Math.round(bounds.width)))
      const regionH = Math.max(0, Math.min(PAGE_H - regionY, Math.round(bounds.height)))
      if (regionW < 12 || regionH < 12) {
        onRegionError?.('Выделенная область выходит за пределы листа — выделите фрагмент внутри страницы.')
        return
      }
      onTrainerRegion?.({
        page: regionPage, x: regionX, y: regionY, w: regionW, h: regionH, image,
      })
      return
    }
    const current = draftRef.current
    if (!current) return
    draftRef.current = null
    setDraft(null)
    if (current.points.length >= 4) {
      // Convert world points to the page-local coordinates the API stores.
      const ys = current.points.filter((_, i) => i % 2 === 1)
      const midY = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0
      const targetPage = pageOfWorldY(midY)
      const base = targetPage * PAGE_H
      const localPoints = current.points.map((v, i) => (i % 2 === 1 ? Math.round((v - base) * 10) / 10 : Math.round(v * 10) / 10))
      if (current.tool === 'pen' && localPoints.every((v, i) => v === localPoints[i % 2])) {
        localPoints[2] = localPoints[0] + 0.1
      }
      onDraw?.({ ...current, page: targetPage, points: localPoints })
    }
  }

  useEffect(() => stopAutoPan, [])

  // Visible world rectangle (for the infinite paper).
  const view: View = {
    x: -pan.x / scale,
    y: -pan.y / scale,
    w: size.w / scale,
    h: size.h / scale,
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={startPan}
      onPointerMove={movePan}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      className="relative h-full min-h-0 w-full overflow-hidden bg-white"
      style={{ touchAction: 'none', cursor: panning ? 'grabbing' : (tool === 'select' ? 'default' : 'crosshair') }}
    >
      <Stage
        name="board"
        width={size.w}
        height={size.h}
        x={pan.x}
        y={pan.y}
        scaleX={scale}
        scaleY={scale}
        onPointerDown={(e) => startDrawing(e, page)}
        onPointerMove={moveDrawing}
        onPointerUp={finishDrawing}
        onPointerLeave={finishDrawing}
        onClick={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
        onTap={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
      >
        <Layer>
          <Group>
            <InfinitePaper paperStyle={paperStyle} view={view} />
            {blocks.filter((b) => b.block_type === 'trainer').map((b) => (
              <Group key={b.id} y={b.page * PAGE_H}>
                <TrainerBlockNode block={b} selected={selectedSet.has(b.id)} onSelect={tool === 'select' ? onSelect : undefined}
                  onMove={tool === 'select' ? onMoveBlock : undefined} onResize={onResizeBlock} />
              </Group>
            ))}
            {blocks.filter((b) => b.block_type !== 'annotation' && b.block_type !== 'trainer').map((b) => (
              <Group key={b.id} y={b.page * PAGE_H}>
                <BlockNode block={b} selected={selectedSet.has(b.id)} viewStyle={viewStyle}
                  onSelect={tool === 'select' ? onSelect : undefined}
                  onMove={tool === 'select' ? onMoveBlock : undefined} onResize={onResizeBlock} />
              </Group>
            ))}
            {blocks.filter((b) => b.block_type === 'annotation').map((b) => (
              <Group key={b.id} y={b.page * PAGE_H} onPointerDown={(e) => {
                if (tool === 'eraser') { e.cancelBubble = true; onErase?.(b.id) }
                else if (tool === 'select') onSelect?.(b.id)
              }}>
                <DrawingShape drawing={{ page: b.page, ...(b.meta as Omit<Drawing, 'page'>) }} selected={selectedId === b.id} />
              </Group>
            ))}
            {draft && <Group listening={false}><DrawingShape drawing={draft} /></Group>}
            {marquee && <Rect {...regionBounds(marquee)} stroke="#2a63f6" strokeWidth={1.5 / scale} fill="rgba(42,99,246,0.10)" listening={false} />}
          </Group>
        </Layer>
        <Layer name="chat-selection" listening={false}>
          {region && <Rect {...regionBounds(region)} stroke="#2a63f6" strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} fill="rgba(42,99,246,0.12)" />}
        </Layer>
      </Stage>
      {inlineTrainer && (
        <div className="pointer-events-none absolute inset-x-0 top-10 z-20 flex justify-center px-2">{inlineTrainer}</div>
      )}
    </div>
  )
}
