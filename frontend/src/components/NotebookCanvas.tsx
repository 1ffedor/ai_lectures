import { useEffect, useMemo, useRef, useState } from 'react'
import { Stage, Layer, Image as KonvaImage, Group, Rect, Line, Transformer } from 'react-konva'
import type Konva from 'konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PaperBackground, PAGE_W, PAGE_H } from './PaperBackground'

type Props = {
  blocks: Block[]
  paperStyle: string
  page: number
  zoom: number
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  onMoveBlock?: (id: string, x: number, y: number) => void
  onResizeBlock?: (id: string, w: number, h: number) => void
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
        <Rect width={block.w} height={block.h} stroke="#c7d2fe" dash={[4, 4]} />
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
          borderStroke="#6366f1"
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
  zoom,
  selectedId,
  onSelect,
  onMoveBlock,
  onResizeBlock,
}: Props) {
  const visible = useMemo(() => blocks.filter((b) => b.page === page), [blocks, page])
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight - 120 })
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [draggingStage, setDraggingStage] = useState(false)
  const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 })
  const [lastPage, setLastPage] = useState(page)

  // Reset the pan offset when switching pages (state lives next to `page`).
  if (lastPage !== page) {
    setLastPage(page)
    setOffset({ x: 0, y: 0 })
  }

  useEffect(() => {
    const el = containerRef.current
    const measure = () => {
      const w = el?.clientWidth ?? window.innerWidth
      const h = el?.clientHeight ?? window.innerHeight - 120
      setSize({ w, h: Math.max(360, h) })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const pageLeft = Math.max(16, (size.w / zoom - PAGE_W) / 2)
  const pageTop = 12

  function onWheel(e: React.WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      return
    }
    // pan with wheel/trackpad (vertical: page scroll, horizontal: side)
    const next = {
      x: offset.x - e.deltaX,
      y: offset.y - e.deltaY,
    }
    next.y = Math.max(-PAGE_H * zoom, Math.min(PAGE_H * zoom, next.y))
    setOffset(next)
  }

  function onMouseDown(e: React.MouseEvent) {
    const target = e.target as HTMLElement
    // Only pan when the click is on the empty canvas/background (not on a block).
    // Konva renders all nodes into a single <canvas>, so we defer to the stage
    // `click` handler to clear the selection; here we only start panning on
    // the background rectangle (it has `listening` false, so pointerdown
    // lands on the canvas too). We therefore pan unconditionally and let
    // Konva's own click/drag handlers win because they call stopPropagation.
    if (target.tagName !== 'CANVAS') return
    if (e.button !== 0) return
    setDraggingStage(true)
    dragStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }

  function onMouseMove(e: React.MouseEvent) {
    if (!draggingStage) return
    const dx = e.clientX - dragStart.current.x
    const dy = e.clientY - dragStart.current.y
    setOffset({ x: dragStart.current.ox + dx, y: dragStart.current.oy + dy })
  }

  function stopDrag() {
    setDraggingStage(false)
  }

  return (
    <div
      ref={containerRef}
      className="flex h-full min-h-[380px] w-full items-start justify-center overflow-hidden bg-neutral-200 dark:bg-neutral-950"
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={stopDrag}
      onMouseLeave={stopDrag}
      style={{ cursor: draggingStage ? 'grabbing' : 'default' }}
    >
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        scaleX={zoom}
        scaleY={zoom}
        onClick={(e) => {
          // click on empty stage clears the selection
          if (e.target === e.target.getStage()) onSelect?.(null)
        }}
        onTap={(e) => {
          if (e.target === e.target.getStage()) onSelect?.(null)
        }}
      >
        <Layer>
          <Group x={pageLeft + offset.x} y={pageTop + offset.y}>
            <PaperBackground paperStyle={paperStyle} />
            {/* margin guide */}
            <Line points={[24, 0, 24, PAGE_H]} stroke="#f87171" strokeWidth={0.6} opacity={0.35} />
            {visible.map((b) => (
              <BlockNode
                key={b.id}
                block={b}
                selected={selectedId === b.id}
                onSelect={onSelect}
                onMove={onMoveBlock}
                onResize={onResizeBlock}
              />
            ))}
            <Rect width={PAGE_W} height={PAGE_H} listening={false} stroke="#000" strokeWidth={0} />
          </Group>
        </Layer>
      </Stage>
    </div>
  )
}
