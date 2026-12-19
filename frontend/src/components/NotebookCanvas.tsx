import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Stage, Layer, Image as KonvaImage, Group, Rect, Transformer, Line, Arrow, Ellipse, Text as KonvaText } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PaperBackground, PAGE_W, PAGE_H } from './PaperBackground'

export type ViewStyle = 'handwriting' | 'text' | 'mixed'
export type DrawTool = 'select' | 'pen' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'eraser' | 'region'
export type Drawing = { page: number; tool: Exclude<DrawTool, 'select' | 'eraser' | 'region'>; color: string; width: number; points: number[] }
export type ChatRegion = { page: number; image: string; bounds?: { x: number; y: number; w: number; h: number } }
export type SelectedRegion = { page: number; x: number; y: number; w: number; h: number; image: string }
export type ZoomMode = 'fit' | 'width' | '100'
type RegionDraft = { page: number; start: [number, number]; end: [number, number] }
/** Extra workspace around the A4 sheet, in page px (x can be negative to the left of the sheet). */
export type BoardGrow = { left: number; right: number; bottom: number }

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
  /** Page (index) whose sheet hosts `inlineTrainer`. */
  inlineTrainerPage?: number
  zoomMode?: ZoomMode | null
  onWheelZoom?: (direction: 1 | -1) => void
  /** Called when drawing reaches the sheet edge and the sheet must grow. */
  onGrow?: (page: number, bounds: BoardGrow) => void
  /** Initial workspace extension per sheet (restored so a grown board looks the same after reload). */
  initialGrow?: BoardGrow
  /** Page of `initialGrow` (the extension is stored per sheet). */
  initialGrowPage?: number
  /** Called after the board stops growing (debounced), so the extension can be saved on the server. */
  onGrowCommit?: (bounds: BoardGrow, page: number) => void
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
  inlineTrainerPage = 0,
  zoomMode = null,
  onWheelZoom,
  onGrow,
  initialGrow,
  initialGrowPage = 0,
  onGrowCommit,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sheetRefs = useRef<(HTMLDivElement | null)[]>([])
  const scrolledPage = useRef<number | null>(null)
  const [availableWidth, setAvailableWidth] = useState(window.innerWidth)
  const draftRef = useRef<Drawing | null>(null)
  const [draft, setDraft] = useState<Drawing | null>(null)
  const regionRef = useRef<RegionDraft | null>(null)
  const regionStage = useRef<Konva.Stage | null>(null)
  const [region, setRegion] = useState<RegionDraft | null>(null)
  const [marquee, setMarquee] = useState<{ page: number; start: [number, number]; end: [number, number] } | null>(null)
  const marqueeRef = useRef<{ page: number; start: [number, number]; end: [number, number] } | null>(null)
  // Growing workspace: extra margins so the sheet can extend left/right/down while drawing.
  // `grow` widens *all* sheets (content stays aligned with its page coordinates), while the
  // visible white sheet is clipped per page by `extent` so a grown sheet of page 1 does not
  // leave huge empty margins around page 2.
  const initial = initialGrow ?? { left: 0, right: 0, bottom: 0 }
  const [grow, setGrow] = useState<BoardGrow>(initial)
  const growRef = useRef(grow)
  const [extent, setExtent] = useState<Record<number, BoardGrow>>(() => (
    initial.left || initial.right || initial.bottom ? { [initialGrowPage]: initial } : {}
  ))
  const autoScroll = useRef<{ raf: number | null; dy: number; dx: number }>({ raf: null, dy: 0, dx: 0 })
  const pendingLeftShift = useRef(0)
  const growCommit = useRef<number | null>(null)
  const onGrowCommitRef = useRef(onGrowCommit)
  onGrowCommitRef.current = onGrowCommit

  // A different lecture/initial value resets the board extension.
  useEffect(() => {
    const next = initialGrow ?? { left: 0, right: 0, bottom: 0 }
    growRef.current = next
    setGrow(next)
    setExtent(next.left || next.right || next.bottom ? { [initialGrowPage]: next } : {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGrow?.left, initialGrow?.right, initialGrow?.bottom, initialGrowPage])

  const sheetW = PAGE_W + grow.left + grow.right
  const sheetH = PAGE_H + grow.bottom
  // Anchor the A4 paper at the same place on screen regardless of growth, so the
  // "fit width" scale depends on the A4 width only and the sheet does not jump the
  // moment the workspace grows by 80px.
  const originX = grow.left
  const originY = 0

  // Zoom is expressed relative to the "fit width" base: at zoom=1 the sheet fits the
  // viewport width; "100%" means one sheet pixel per CSS pixel; "fit" also fits height.
  // Kept as pure functions of the (integer) zoom state so scale never accumulates float error.
  const scaleBase = zoomMode === 'fit'
    ? Math.max(0.25, Math.min((availableWidth - 32) / PAGE_W, (window.innerHeight - 140) / PAGE_H))
    : zoomMode === '100' ? 1 : Math.max(0.25, Math.min(1, (availableWidth - 32) / PAGE_W))
  // At zoom=1 the sheet fits the viewport width; "100%" is one sheet pixel per CSS pixel.
  const scale = zoomMode === 'fit' || zoomMode === '100' ? scaleBase : scaleBase * zoom
  const selectedSet = new Set(selectedIds ?? (selectedId ? [selectedId] : []))

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms the sheet.
  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      onWheelZoom?.(event.deltaY < 0 ? 1 : -1)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [onWheelZoom])

  useEffect(() => {
    const measure = () => setAvailableWidth(containerRef.current?.clientWidth || window.innerWidth)
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (containerRef.current) observer?.observe(containerRef.current)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [])

  useEffect(() => {
    if (scrolledPage.current === page) {
      scrolledPage.current = null
      return
    }
    const container = containerRef.current
    const sheet = sheetRefs.current[page]
    if (container && sheet) container.scrollTop = Math.max(0, sheet.offsetTop - 16)
  }, [page])

  function trackPage() {
    const container = containerRef.current
    if (!container) return
    const midpoint = container.scrollTop + container.clientHeight / 3
    let current = 0
    for (let i = 0; i < pageCount; i++) {
      const sheet = sheetRefs.current[i]
      if (sheet && sheet.offsetTop <= midpoint) current = i
    }
    if (current !== page) {
      scrolledPage.current = current
      onPageChange?.(current)
    }
  }

  // The extension applies to the sheet being drawn on; remember its page for the commit.
  const growPage = useRef(page)
  useEffect(() => { growPage.current = page }, [page])

  // A grow commit is debounced while the user keeps pushing the edge; flush it when
  // the drawing stops so the extension is not lost on quick strokes.
  function flushGrowCommit() {
    if (!growCommit.current) return
    window.clearTimeout(growCommit.current)
    growCommit.current = null
    onGrowCommitRef.current?.(growRef.current, growPage.current)
  }

  function point(event: Konva.KonvaEventObject<PointerEvent>): [number, number] | null {
    const position = event.target.getStage()?.getPointerPosition()
    if (!position) return null
    const g = growRef.current
    return [
      Math.max(-g.left, Math.min(PAGE_W + g.right, position.x / scale - originX)),
      Math.max(0, Math.min(PAGE_H + g.bottom, position.y / scale)),
    ]
  }

  // While drawing, auto-pan when the pointer nears a viewport edge and grow the sheet
  // beyond its A4 bounds so a stroke can continue left, right or down.
  function stopAutoScroll() {
    if (autoScroll.current.raf !== null) cancelAnimationFrame(autoScroll.current.raf)
    autoScroll.current = { raf: null, dy: 0, dx: 0 }
  }

  function startAutoScroll() {
    if (autoScroll.current.raf !== null) return
    function tick() {
      const state = autoScroll.current
      const container = containerRef.current
      if (!container || (state.dy === 0 && state.dx === 0)) {
        state.raf = null
        return
      }
      const before = { top: container.scrollTop, left: container.scrollLeft }
      container.scrollTop += state.dy
      container.scrollLeft += state.dx
      // Growing when the pointer keeps pushing at the very edge (no scroll left to do).
      const atBottom = state.dy > 0 && container.scrollTop === before.top
      const atRight = state.dx > 0 && container.scrollLeft === before.left
      const atLeft = state.dx < 0 && container.scrollLeft === before.left
      if (atBottom || atRight || atLeft) {
        const g = growRef.current
        const next = {
          left: atLeft ? g.left + 80 : g.left,
          right: atRight ? g.right + 80 : g.right,
          bottom: atBottom ? g.bottom + 80 : g.bottom,
        }
        if (next !== g) {
          growRef.current = next
          // Growing to the left shifts the sheet right in page space; keep the viewport
          // anchored so the stroke does not jump under the pointer.
          if (next.left !== g.left) pendingLeftShift.current = (next.left - g.left) * scale
          setGrow(next)
          const target = growPage.current
          setExtent((prev) => ({ ...prev, [target]: next }))
          onGrow?.(target, next)
          // Save the extension once the user stops pushing at the edge.
          if (growCommit.current) window.clearTimeout(growCommit.current)
          growCommit.current = window.setTimeout(() => {
            onGrowCommitRef.current?.(growRef.current, growPage.current)
            growCommit.current = null
          }, 700)
        }
      }
      state.raf = requestAnimationFrame(tick)
    }
    autoScroll.current.raf = requestAnimationFrame(tick)
  }

  function updateEdgeAutoScroll(evt: PointerEvent) {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const edge = 48
    const x = evt.clientX
    const y = evt.clientY
    let dx = 0
    let dy = 0
    if (x > rect.right - edge) dx = 14
    else if (x < rect.left + edge) dx = -14
    if (y > rect.bottom - edge) dy = 14
    else if (y < rect.top + edge) dy = -14
    autoScroll.current.dx = dx
    autoScroll.current.dy = dy
    if (dx || dy) startAutoScroll()
    else stopAutoScroll()
  }

  function startDrawing(event: Konva.KonvaEventObject<PointerEvent>, index: number) {
    if (tool === 'eraser' || event.evt.button > 0) return
    const p = point(event)
    if (!p) return
    if (tool === 'select') {
      // Empty-canvas drag draws a marquee for multi-selection.
      const stage = event.target.getStage()
      if (stage && event.target === stage && onMultiSelect) {
        const next = { page: index, start: p, end: p }
        marqueeRef.current = next
        setMarquee(next)
      }
      return
    }
    onSelect?.(null)
    if (tool === 'region') {
      const next = { page: index, start: p, end: p }
      regionRef.current = next
      regionStage.current = event.target.getStage()
      setRegion(next)
      return
    }
    const next = { page: index, tool, color, width: strokeWidth, points: [...p, ...p] }
    draftRef.current = next
    setDraft(next)
    updateEdgeAutoScroll(event.evt as PointerEvent)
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
    updateEdgeAutoScroll(event.evt as PointerEvent)
  }

  function finishDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
    stopAutoScroll()
    flushGrowCommit()
    const currentMarquee = marqueeRef.current
    if (currentMarquee) {
      const finalPoint = point(event)
      const bounds = regionBounds(finalPoint ? { ...currentMarquee, end: finalPoint } : currentMarquee)
      marqueeRef.current = null
      setMarquee(null)
      const hit = blocks
        .filter((b) => b.page === currentMarquee.page && b.block_type !== 'annotation')
        .filter((b) => b.x < bounds.x + bounds.width && b.x + b.w > bounds.x && b.y < bounds.y + bounds.height && b.y + b.h > bounds.y)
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
        const width = bounds.width * scale
        const height = bounds.height * scale
        image = stage.toDataURL({ x: bounds.x * scale, y: bounds.y * scale, width, height,
          pixelRatio: Math.min(4, 1500 / Math.max(width, height)), mimeType: 'image/jpeg', quality: 0.87 })
      } catch {
        onRegionError?.('Не удалось получить изображение. Попробуйте выделить область заново.')
        return
      } finally { overlay?.show() }
      onTrainerRegion?.({
        page: currentRegion.page, x: Math.round(bounds.x), y: Math.round(bounds.y), w: Math.round(bounds.width), h: Math.round(bounds.height), image,
      })
      return
    }
    const current = draftRef.current
    if (!current) return
    draftRef.current = null
    setDraft(null)
    if (current.points.length >= 4) {
      if (current.tool === 'pen' && current.points.every((v, i) => v === current.points[i % 2])) {
        current.points = [...current.points.slice(0, 2), current.points[0] === PAGE_W ? PAGE_W - .1 : current.points[0] + .1, current.points[1]]
      }
      onDraw?.(current)
    }
  }

  useEffect(() => stopAutoScroll, [])

  useEffect(() => () => { if (growCommit.current) window.clearTimeout(growCommit.current) }, [])

  // Compensate the scroll when the sheet grows to the left, so the view stays put.
  useEffect(() => {
    const shift = pendingLeftShift.current
    if (!shift || !containerRef.current) return
    pendingLeftShift.current = 0
    containerRef.current.scrollLeft += shift
  }, [grow.left])

  return (
    <div ref={containerRef} onScroll={trackPage} className="relative h-full min-h-0 w-full overflow-auto bg-neutral-200 dark:bg-neutral-950">
      <div className="mx-auto flex min-w-max flex-col items-center gap-8 px-4 py-6">
        {Array.from({ length: Math.max(1, pageCount) }, (_, index) => {
          // Each sheet's white paper is clipped to its own extension (always including A4
          // itself), so extending sheet 1 does not add empty margins around the others.
          const own = extent[index] ?? { left: 0, right: 0, bottom: 0 }
          const clipX = (grow.left - Math.min(own.left, grow.left)) * scale
          const clipY = 0
          const clipW = (PAGE_W + Math.min(own.left, grow.left) + Math.min(own.right, grow.right)) * scale
          const clipH = (PAGE_H + Math.min(own.bottom, grow.bottom)) * scale
          const expanded = own.left > 0 || own.right > 0 || own.bottom > 0
          const clip = { clipX, clipY, clipWidth: clipW, clipHeight: clipH }
          return (
            <div key={index} ref={(el) => { sheetRefs.current[index] = el }} className="relative">
              <div className="mb-2 flex items-center justify-between text-sm font-medium text-neutral-600 dark:text-neutral-300">
                <span>Лист {index + 1}</span>
                {expanded ? <span>рабочее поле расширено</span> : <span>A4 · 210 × 297 мм</span>}
              </div>
              <div className="overflow-hidden rounded-sm bg-white shadow-lg ring-1 ring-black/5" style={{ touchAction: 'none', cursor: tool === 'select' ? 'default' : 'crosshair' }}>
                <Stage
                  name={`sheet-${index}`}
                  width={sheetW * scale}
                  height={sheetH * scale}
                  scaleX={scale}
                  scaleY={scale}
                  onPointerDown={(e) => startDrawing(e, index)}
                  onPointerMove={moveDrawing}
                  onPointerUp={finishDrawing}
                  onPointerLeave={finishDrawing}
                  onClick={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
                  onTap={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
                >
                  <Layer {...clip}>
                    <Group>
                      <Group x={originX} y={originY}>
                        <PaperBackground paperStyle={paperStyle} width={PAGE_W} height={PAGE_H} />
                        {blocks.filter((b) => b.page === index && b.block_type === 'trainer').map((b) => (
                          <TrainerBlockNode key={b.id} block={b} selected={selectedSet.has(b.id)} onSelect={tool === 'select' ? onSelect : undefined}
                            onMove={tool === 'select' ? onMoveBlock : undefined} onResize={onResizeBlock} />
                        ))}
                        {blocks.filter((b) => b.page === index && b.block_type !== 'annotation' && b.block_type !== 'trainer').map((b) => (
                          <BlockNode key={b.id} block={b} selected={selectedSet.has(b.id)} viewStyle={viewStyle}
                            onSelect={tool === 'select' ? onSelect : undefined} onMove={tool === 'select' ? onMoveBlock : undefined} onResize={onResizeBlock} />
                        ))}
                        {blocks.filter((b) => b.page === index && b.block_type === 'annotation').map((b) => (
                          <Group key={b.id} onPointerDown={(e) => {
                            if (tool === 'eraser') { e.cancelBubble = true; onErase?.(b.id) }
                            else if (tool === 'select') onSelect?.(b.id)
                          }}>
                            <DrawingShape drawing={{ page: index, ...(b.meta as Omit<Drawing, 'page'>) }} selected={selectedId === b.id} />
                          </Group>
                        ))}
                        {draft?.page === index && <Group listening={false}><DrawingShape drawing={draft} /></Group>}
                        {marquee?.page === index && <Rect {...regionBounds(marquee)} stroke="#2a63f6" strokeWidth={1.5 / scale} fill="rgba(42,99,246,0.10)" listening={false} />}
                      </Group>
                    </Group>
                  </Layer>
                  <Layer name="chat-selection" listening={false} {...clip}>
                    {region?.page === index && <Rect {...regionBounds(region)} x={regionBounds(region).x + originX} y={regionBounds(region).y + originY} stroke="#2a63f6" strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} fill="rgba(42,99,246,0.12)" />}
                  </Layer>
                </Stage>
              </div>
              {inlineTrainer && inlineTrainerPage === index && (
                <div className="pointer-events-none absolute inset-x-0 top-10 z-20 flex justify-center px-2">{inlineTrainer}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
