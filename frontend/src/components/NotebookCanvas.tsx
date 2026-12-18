import { useEffect, useRef, useState } from 'react'
import { Stage, Layer, Image as KonvaImage, Group, Rect, Transformer, Line, Arrow, Ellipse } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PaperBackground, PAGE_W, PAGE_H } from './PaperBackground'

export type DrawTool = 'select' | 'pen' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'eraser'
export type Drawing = { page: number; tool: Exclude<DrawTool, 'select' | 'eraser'>; color: string; width: number; points: number[] }

type Props = {
  blocks: Block[]
  paperStyle: string
  page: number
  pageCount: number
  onPageChange?: (page: number) => void
  zoom: number
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  onMoveBlock?: (id: string, x: number, y: number) => void
  onResizeBlock?: (id: string, w: number, h: number) => void
  tool?: DrawTool
  color?: string
  strokeWidth?: number
  onDraw?: (drawing: Drawing) => void
  onErase?: (id: string) => void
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

function BlockNode({
  block,
  selected,
  onSelect,
  onMove,
  onResize,
}: {
  block: Block
  selected: boolean
  onSelect?: (id: string | null) => void
  onMove?: (id: string, x: number, y: number) => void
  onResize?: (id: string, w: number, h: number) => void
}) {
  const [img] = useImage(blockFileUrl(block.png_path), 'anonymous')
  const groupRef = useRef<Konva.Group>(null)
  const trRef = useRef<Konva.Transformer>(null)

  useEffect(() => {
    if (!trRef.current) return
    if (selected && groupRef.current) {
      trRef.current.nodes([groupRef.current])
    } else {
      trRef.current.nodes([])
    }
    trRef.current.getLayer()?.batchDraw()
  }, [selected, img])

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
  selectedId,
  onSelect,
  onMoveBlock,
  onResizeBlock,
  tool = 'select',
  color = '#1a1a1f',
  strokeWidth = 3,
  onDraw,
  onErase,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sheetRefs = useRef<(HTMLDivElement | null)[]>([])
  const scrolledPage = useRef<number | null>(null)
  const [availableWidth, setAvailableWidth] = useState(window.innerWidth)
  const draftRef = useRef<Drawing | null>(null)
  const [draft, setDraft] = useState<Drawing | null>(null)
  const scale = Math.max(.25, Math.min(1, (availableWidth - 32) / PAGE_W)) * zoom

  useEffect(() => {
    const measure = () => setAvailableWidth(containerRef.current?.clientWidth || window.innerWidth)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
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
    const next = { page: index, tool, color, width: strokeWidth, points: [...p, ...p] }
    draftRef.current = next
    setDraft(next)
  }

  function moveDrawing(event: Konva.KonvaEventObject<PointerEvent>) {
    const current = draftRef.current
    const p = point(event)
    if (!current || !p) return
    const points = current.tool === 'pen' ? [...current.points, ...p] : [...current.points.slice(0, 2), ...p]
    const next = { ...current, points }
    draftRef.current = next
    setDraft(next)
  }

  function finishDrawing() {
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
                      <BlockNode key={b.id} block={b} selected={selectedId === b.id}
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
              </Stage>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
