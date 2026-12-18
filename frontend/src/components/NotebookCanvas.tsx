import { useEffect, useRef, useState } from 'react'
import { Stage, Layer, Image as KonvaImage, Group, Rect, Transformer, Line, Arrow, Ellipse, Text as KonvaText } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PaperBackground, PAGE_W, PAGE_H } from './PaperBackground'

export type ViewStyle = 'handwriting' | 'text' | 'mixed'
export type DrawTool = 'select' | 'pen' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'eraser' | 'region'
export type Drawing = { page: number; tool: Exclude<DrawTool, 'select' | 'eraser' | 'region'>; color: string; width: number; points: number[] }
export type ChatRegion = { page: number; image: string }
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
  onSelect?: (id: string | null) => void
  onMoveBlock?: (id: string, x: number, y: number) => void
  onResizeBlock?: (id: string, w: number, h: number) => void
  tool?: DrawTool
  color?: string
  strokeWidth?: number
  onDraw?: (drawing: Drawing) => void
  onErase?: (id: string) => void
  onRegion?: (region: ChatRegion) => void
  onRegionError?: (message: string) => void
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

export function NotebookCanvas({
  blocks,
  paperStyle,
  page,
  pageCount,
  onPageChange,
  zoom,
  viewStyle = 'handwriting',
  selectedId,
  onSelect,
  onMoveBlock,
  onResizeBlock,
  tool = 'select',
  color = '#1a1a1f',
  strokeWidth = 3,
  onDraw,
  onErase,
  onRegion,
  onRegionError,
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
  const scale = Math.max(.25, Math.min(1, (availableWidth - 32) / PAGE_W)) * zoom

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

  function point(event: Konva.KonvaEventObject<PointerEvent>): [number, number] | null {
    const position = event.target.getStage()?.getPointerPosition()
    if (!position) return null
    return [Math.max(0, Math.min(PAGE_W, position.x / scale)), Math.max(0, Math.min(PAGE_H, position.y / scale))]
  }

  function startDrawing(event: Konva.KonvaEventObject<PointerEvent>, index: number) {
    if (tool === 'select' || tool === 'eraser' || event.evt.button > 0) return
    const p = point(event)
    if (!p) return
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
  }

  function moveDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
    const current = draftRef.current
    const p = point(event)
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
  }

  function finishDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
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
      const overlay = stage.findOne('.chat-selection')
      try {
        overlay?.hide()
        const width = bounds.width * scale
        const height = bounds.height * scale
        const image = stage.toDataURL({ x: bounds.x * scale, y: bounds.y * scale, width, height,
          pixelRatio: Math.min(4, 1500 / Math.max(width, height)), mimeType: 'image/jpeg', quality: 0.87 })
        onRegion?.({ page: currentRegion.page, image })
      } catch {
        onRegionError?.('Не удалось получить изображение. Попробуйте выделить область заново.')
      } finally { overlay?.show() }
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

  return (
    <div ref={containerRef} onScroll={trackPage} className="relative h-full min-h-0 w-full overflow-auto bg-neutral-200 dark:bg-neutral-950">
      <div className="mx-auto flex min-w-max flex-col items-center gap-8 px-4 py-6">
        {Array.from({ length: Math.max(1, pageCount) }, (_, index) => (
          <div key={index} ref={(el) => { sheetRefs.current[index] = el }} className="relative">
            <div className="mb-2 flex items-center justify-between text-xs text-neutral-500">
              <span>Лист {index + 1}</span><span>A4 · 210 × 297 мм</span>
            </div>
            <div className="overflow-hidden rounded-sm bg-white shadow-lg ring-1 ring-black/5" style={{ touchAction: tool === 'select' ? 'auto' : 'none', cursor: tool === 'select' ? 'default' : 'crosshair' }}>
              <Stage
                width={PAGE_W * scale}
                height={PAGE_H * scale}
                scaleX={scale}
                scaleY={scale}
                onPointerDown={(e) => startDrawing(e, index)}
                onPointerMove={moveDrawing}
                onPointerUp={finishDrawing}
                onPointerLeave={finishDrawing}
                onClick={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
                onTap={(e) => { if (e.target === e.target.getStage()) onSelect?.(null) }}
              >
                <Layer>
                  <Group>
                    <PaperBackground paperStyle={paperStyle} />
                    {blocks.filter((b) => b.page === index && b.block_type !== 'annotation').map((b) => (
                      <BlockNode key={b.id} block={b} selected={selectedId === b.id} viewStyle={viewStyle}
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
                  </Group>
                </Layer>
                <Layer name="chat-selection" listening={false}>
                  {region?.page === index && <Rect {...regionBounds(region)} stroke="#2a63f6" strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} fill="rgba(42,99,246,0.12)" />}
                </Layer>
              </Stage>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
