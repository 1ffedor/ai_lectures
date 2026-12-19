import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { NotebookCanvas } from '../components/NotebookCanvas'

const fake = vi.hoisted(() => ({
  position: { x: 0, y: 0 },
  stage: null as any,
  handlers: null as null | { down: any; move: any; up: any; background: any },
  stageProps: [] as any[],
}))

vi.mock('react-konva', () => {
  const stage: any = { getPointerPosition: () => fake.position }
  fake.stage = stage
  stage.getStage = () => stage
  const Stage = ({ children, onPointerDown, onPointerMove, onPointerUp, ...props }: any) => {
    fake.stageProps.push(props)
    const background = { target: stage, evt: { button: 0, clientX: 0, clientY: 0 } }
    fake.handlers = { down: onPointerDown, move: onPointerMove, up: onPointerUp, background }
    return <div data-testid="stage" onMouseDown={() => onPointerDown?.(background)}>{children}</div>
  }
  const Group = ({ children }: any) => <div>{children}</div>
  const Stub = () => null
  return { Stage, Group, Layer: Group, Rect: Stub, Line: Stub, Arrow: Stub, Ellipse: Stub, Image: Stub, Transformer: Stub, Text: Stub }
})

let frames: FrameRequestCallback[] = []

beforeEach(() => {
  frames = []
  fake.stageProps = []
  fake.position = { x: 0, y: 0 }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  Object.defineProperty(window, 'innerWidth', { value: 1400, writable: true, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 900, writable: true, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** The camera (pan) sits on the Stage as x/y; the board fills the whole container. */
function stage() {
  return fake.stageProps.at(-1)
}

describe('NotebookCanvas infinite board', () => {
  it('renders one full-viewport board instead of stacked A4 sheets', () => {
    render(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={2} zoom={1} tool="pen" />)
    expect(fake.stageProps.length).toBeGreaterThan(0)
    const props = stage()
    expect(props.name).toBe('board')
    expect(props.width).toBe(1400)
    // No "A4" sheet captions anymore: the gray area is the field itself.
    expect(document.body.textContent).not.toMatch(/A4 · 210 × 297 мм/)
    expect(document.body.textContent).not.toMatch(/Лист 1/)
  })

  it('lets a stroke go beyond the old A4 bounds in any direction (negative and large coordinates)', () => {
    const onDraw = vi.fn()
    render(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={1} zoom={1} tool="pen" onDraw={onDraw} />)
    const h = fake.handlers!
    // The camera centres the page horizontally: pan.x = (1400 - 794) / 2 = 303, pan.y = 16.
    // Start at screen (100, 50) => world (-203, 34) — left of and above the A4 page.
    fake.position = { x: 100, y: 50 }
    h.down({ ...h.background, evt: { button: 0, clientX: 100, clientY: 50 } })
    // Drag to screen (1300, 1300) => world (997, 1284) — beyond the page width and height.
    for (const [x, y] of [[400, 300], [900, 700], [1300, 1300]]) {
      fake.position = { x, y }
      h.move({ target: fake.stage, evt: { button: 0, clientX: x, clientY: y } })
    }
    h.up({ target: fake.stage, evt: { button: 0 } })
    expect(onDraw).toHaveBeenCalledTimes(1)
    const drawing = onDraw.mock.calls[0][0]
    expect(drawing.page).toBe(0)
    expect(drawing.points[0]).toBeLessThan(0) // left of the page origin — used to be clamped to 0
    expect(drawing.points.at(-2)).toBeGreaterThan(794) // far right, past A4 width
    expect(drawing.points.at(-1)).toBeGreaterThan(1123) // below A4 height
    expect(drawing.points.at(-2)).toBeCloseTo(1300 - 303, 0)
    expect(drawing.points.at(-1)).toBeCloseTo(1300 - 16, 0)
  })

  it('pans the field with the wheel and keeps the pointer-to-world mapping in sync', () => {
    const onDraw = vi.fn()
    render(<NotebookCanvas blocks={[]} paperStyle="grid" page={0} pageCount={1} zoom={1} tool="pen" onDraw={onDraw} />)
    const container = document.querySelector('.overflow-hidden') as HTMLElement
    const before = { ...stage() }

    // Scroll down by 120 and right by 40: the camera moves the opposite way.
    fireEvent.wheel(container, { deltaY: 120, deltaX: 40 })
    expect(stage().y).toBe(before.y - 120)
    expect(stage().x).toBe(before.x - 40)

    // A stroke at screen (10, 10) now maps to world ((10 - x) / 1, (10 - y) / 1) with the new pan.
    const h = fake.handlers!
    fake.position = { x: 10, y: 10 }
    h.down({ ...h.background, evt: { button: 0, clientX: 10, clientY: 10 } })
    fake.position = { x: 120, y: 60 }
    h.move({ target: fake.stage, evt: { button: 0, clientX: 120, clientY: 60 } })
    h.up({ target: fake.stage, evt: { button: 0 } })
    expect(onDraw).toHaveBeenCalledTimes(1)
    expect(onDraw.mock.calls[0][0].points.slice(0, 2)).toEqual([10 - (before.x - 40), 10 - (before.y - 120)])
  })

  it('zooms with Ctrl+wheel and keeps the world point under the viewport center', () => {
    const onWheelZoom = vi.fn()
    const { rerender } = render(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={1} zoom={1} tool="pen" onWheelZoom={onWheelZoom} />)
    const container = document.querySelector('.overflow-hidden') as HTMLElement
    fireEvent.wheel(container, { deltaY: -100, ctrlKey: true })
    expect(onWheelZoom).toHaveBeenCalledWith(1)

    // Centre world point before the zoom change.
    const before = stage()
    const centreWorldX = (700 - before.x) / before.scaleX
    const centreWorldY = (450 - before.y) / before.scaleX

    rerender(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={1} zoom={2} tool="pen" onWheelZoom={onWheelZoom} />)
    const after = stage()
    expect(after.scaleX).toBe(before.scaleX * 2)
    expect((700 - after.x) / after.scaleX).toBeCloseTo(centreWorldX, 0)
    expect((450 - after.y) / after.scaleX).toBeCloseTo(centreWorldY, 0)
  })

  it('auto-pans the camera while a stroke is held at the viewport edge', () => {
    const onDraw = vi.fn()
    render(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={1} zoom={1} tool="pen" onDraw={onDraw} />)
    const container = document.querySelector('.overflow-hidden') as HTMLElement
    container.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    const h = fake.handlers!
    const before = { ...stage() }
    fake.position = { x: 500, y: 400 }
    h.down({ ...h.background, evt: { button: 0, clientX: 500, clientY: 400 } })
    fake.position = { x: 990, y: 790 }
    h.move({ target: fake.stage, evt: { button: 0, clientX: 990, clientY: 790 } })

    act(() => {
      for (let i = 0; i < 3 && frames.length; i++) frames.shift()!(16)
    })
    // The camera moved left/up so the stroke can continue to the right and down.
    expect(stage().x).toBeLessThan(before.x)
    expect(stage().y).toBeLessThan(before.y)
    h.up({ target: fake.stage, evt: { button: 0 } })
  })
})
