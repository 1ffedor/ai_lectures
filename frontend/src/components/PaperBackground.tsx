import { Rect, Line } from 'react-konva'

export const PAGE_W = 794
export const PAGE_H = 1123

type Props = {
  paperStyle: string
  width?: number
  height?: number
}

/** Draws the notebook paper: blank, lined or grid. */
export function PaperBackground({ paperStyle, width = PAGE_W, height = PAGE_H }: Props) {
  const lineColor = '#c9d6e8'
  const lineStep = 32
  const gridStep = 24

  return (
    <>
      <Rect
        x={0}
        y={0}
        width={width}
        height={height}
        fill="#ffffff"
        shadowColor="#000"
        shadowBlur={18}
        shadowOpacity={0.14}
        shadowOffsetY={4}
        cornerRadius={4}
      />
      {paperStyle === 'lined' &&
        Array.from({ length: Math.floor(height / lineStep) }).map((_, i) => {
          const y = (i + 1) * lineStep
          return (
            <Line key={`l-${i}`} points={[28, y, width - 24, y]} stroke={lineColor} strokeWidth={1} />
          )
        })}
      {paperStyle === 'grid' &&
        Array.from({ length: Math.floor(width / gridStep) }).map((_, i) => {
          const x = (i + 1) * gridStep
          return <Line key={`vx-${i}`} points={[x, 0, x, height]} stroke={lineColor} strokeWidth={0.6} />
        })}
      {paperStyle === 'grid' &&
        Array.from({ length: Math.floor(height / gridStep) }).map((_, i) => {
          const y = (i + 1) * gridStep
          return <Line key={`hy-${i}`} points={[0, y, width, y]} stroke={lineColor} strokeWidth={0.6} />
        })}
    </>
  )
}
