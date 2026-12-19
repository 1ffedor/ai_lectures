import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NotebookCanvas } from '../components/NotebookCanvas'

const fake = vi.hoisted(() => ({
  position: { x: 0, y: 0 },
  capture: vi.fn(() => 'data:image/jpeg;base64,region'),
  hide: vi.fn(),
  show: vi.fn(),
  camera: { x: 0, y: 0, scale: 1 },
}))

vi.mock('react-konva', () => {
  const stage = {
    getPointerPosition: () => fake.position,
    toDataURL: fake.capture,
    findOne: () => ({ hide: fake.hide, show: fake.show }),
  }
  const Stage = ({ children, onPointerDown, onPointerMove, onPointerUp, x, y, scaleX }: any) => {
    fake.camera = { x, y, scale: scaleX }
    const event = { target: { getStage: () => stage }, evt: { button: 0 } }
    return <div data-testid="mock-stage" onMouseDown={() => onPointerDown(event)} onMouseMove={() => onPointerMove(event)} onMouseUp={() => onPointerUp(event)}>{children}</div>
  }
  const Group = ({ children }: any) => <div>{children}</div>
  const Stub = () => null
  return { Stage, Group, Layer: Group, Rect: Stub, Line: Stub, Arrow: Stub, Ellipse: Stub, Image: Stub, Transformer: Stub }
})

describe('Notebook region selection', () => {
  it('exports only the dragged image area with the selection overlay hidden', () => {
    const onRegion = vi.fn()
    render(<NotebookCanvas blocks={[]} paperStyle="blank" page={0} pageCount={1} zoom={1} tool="region" onTrainerRegion={onRegion} />)
    const stage = screen.getByTestId('mock-stage')
    fake.position = { x: 300, y: 250 }
    fireEvent.mouseDown(stage)
    fake.position = { x: 100, y: 80 }
    fireEvent.mouseMove(stage)
    fireEvent.mouseUp(stage)
    expect(fake.hide).toHaveBeenCalled()
    // The captured rect is in screen space: world coords are shifted by the camera pan.
    const { x: panX, y: panY } = fake.camera
    expect(fake.capture).toHaveBeenCalledWith(expect.objectContaining({ x: 100, y: 80, width: 200, height: 170, mimeType: 'image/jpeg' }))
    // World coordinates of the region: screen - pan (the board auto-centres the page).
    // The marquee starts left of the sheet, so x is clamped to the page edge.
    expect(onRegion).toHaveBeenCalledWith(expect.objectContaining({
      page: 0, x: Math.max(0, 100 - panX), y: 80 - panY, w: 200, h: 170, image: 'data:image/jpeg;base64,region',
    }))
    expect(fake.show).toHaveBeenCalled()
  })

  it('clamps the region to the page bounds when the marquee crosses the sheet edge', () => {
    const onRegion = vi.fn()
    render(<NotebookCanvas blocks={[]} paperStyle="blank" page={0} pageCount={1} zoom={1} tool="region" onTrainerRegion={onRegion} />)
    const stage = screen.getByTestId('mock-stage')
    // Drag from well outside the right/bottom edge into the page.
    fake.position = { x: 2000, y: 2000 }
    fireEvent.mouseDown(stage)
    fake.position = { x: 500, y: 400 }
    fireEvent.mouseMove(stage)
    fireEvent.mouseUp(stage)
    const region = onRegion.mock.calls[0]?.[0]
    expect(region).toBeDefined()
    expect(region.x).toBeGreaterThanOrEqual(0)
    expect(region.y).toBeGreaterThanOrEqual(0)
    expect(region.x + region.w).toBeLessThanOrEqual(794)
    expect(region.y + region.h).toBeLessThanOrEqual(1123)
  })
})
