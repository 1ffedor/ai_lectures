import { useEffect, useMemo, useState } from 'react'
import { Stage, Layer, Image as KonvaImage, Group } from 'react-konva'
import useImage from 'use-image'
import type { Block } from '../lib/types'
import { blockFileUrl } from '../lib/api'
import { PaperBackground, PAGE_W } from './PaperBackground'

type Props = {
  blocks: Block[]
  paperStyle: string
  page: number
  zoom: number
  onMoveBlock?: (id: string, x: number, y: number) => void
}

function BlockImage({ block, onMove }: { block: Block; onMove?: (id: string, x: number, y: number) => void }) {
  const [img] = useImage(blockFileUrl(block.png_path), 'anonymous')
  return (
    <Group
      x={block.x}
      y={block.y}
      draggable={Boolean(onMove)}
      onDragEnd={(e) => {
        onMove?.(block.id, e.target.x(), e.target.y())
      }}
    >
      {img && (
        <KonvaImage image={img} width={block.w} height={block.h} opacity={0.95} />
      )}
    </Group>
  )
}

export function NotebookCanvas({ blocks, paperStyle, page, zoom, onMoveBlock }: Props) {
  const visible = useMemo(() => blocks.filter((b) => b.page === page), [blocks, page])
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight - 120 })

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight - 120 })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <Stage
      width={size.w}
      height={size.h}
      scaleX={zoom}
      scaleY={zoom}
    >
      <Layer>
        <Group x={Math.max(0, (size.w / zoom - PAGE_W) / 2)} y={12}>
          <PaperBackground paperStyle={paperStyle} />
          {visible.map((b) => (
            <BlockImage key={b.id} block={b} onMove={onMoveBlock} />
          ))}
        </Group>
      </Layer>
    </Stage>
  )
}
