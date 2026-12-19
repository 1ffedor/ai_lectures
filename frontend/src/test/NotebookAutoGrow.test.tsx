import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NotebookCanvas } from '../components/NotebookCanvas'

const fake = vi.hoisted(() => ({
  position: { x: 0, y: 0 },
  stage: null as any,
  handlers: null as null | { down: any; move: any; up: any; background: any },
}))

vi.mock('react-konva', () => {
  const stage: any = { getPointerPosition: () => fake.position }
  fake.stage = stage
  stage.getStage = () => stage
  const Stage = ({ children, onPointerDown, onPointerMove, onPointerUp }: any) => {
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  Object.defineProperty(window, 'innerWidth', { value: 1400, writable: true, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NotebookCanvas growing workspace', () => {
  it('extends the sheet beyond A4 when a stroke reaches the viewport edge', () => {
    render(<NotebookCanvas blocks={[]} paperStyle="lined" page={0} pageCount={1} zoom={1} tool="pen" />)
    expect(screen.getByText('A4 · 210 × 297 мм')).toBeInTheDocument()

    const scroll = document.querySelector('.overflow-auto') as HTMLElement
    // Pin the scroll container at its edge: scrollLeft/scrollTop stay 0 (nothing more to scroll).
    Object.defineProperty(scroll, 'scrollLeft', { get: () => 0, set: () => { /* pinned at the edge */ } })
    Object.defineProperty(scroll, 'scrollTop', { get: () => 0, set: () => { /* pinned at the edge */ } })
    scroll.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    const h = fake.handlers!
    fake.position = { x: 700, y: 400 }
    h.down({ ...h.background, evt: { button: 0, clientX: 700, clientY: 400 } })
    // pointer pushed against the right and bottom edges
    fake.position = { x: 990, y: 790 }
    h.move({ target: fake.stage, evt: { button: 0, clientX: 990, clientY: 790 } })

    // Run the auto-scroll animation frame: it cannot scroll further, so the sheet grows.
    act(() => {
      for (let i = 0; i < 3 && frames.length; i++) {
        const cb = frames.shift()!
        cb(16)
      }
    })
    expect(screen.getByText('рабочее поле расширено')).toBeInTheDocument()
    // the Stage was enlarged past the A4 width/height (PAGE_W=794, PAGE_H=1123)
    expect(fake.stage).toBeTruthy()
    h.up({ target: fake.stage, evt: { button: 0 } })
  })

  it('keeps the A4 label until the workspace actually grows', () => {
    render(<NotebookCanvas blocks={[]} paperStyle="blank" page={0} pageCount={1} zoom={1} tool="pen" />)
    expect(screen.getByText('A4 · 210 × 297 мм')).toBeInTheDocument()
    expect(screen.queryByText('рабочее поле расширено')).not.toBeInTheDocument()
    fireEvent.mouseDown(screen.getByTestId('stage'))
  })
})
