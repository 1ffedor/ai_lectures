import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotebookPage } from '../pages/NotebookPage'
import { ToastProvider } from '../components/ui/Toast'

const fake = vi.hoisted(() => ({
  position: { x: 0, y: 0 },
  capture: vi.fn(() => 'data:image/jpeg;base64,region'),
  hide: vi.fn(),
  show: vi.fn(),
  stages: {} as Record<string, { down: any; move: any; up: any; background: any; stage: any }>,
  scale: 1,
}))

vi.mock('react-konva', () => {
  const stage: any = {
    getPointerPosition: () => fake.position,
    toDataURL: fake.capture,
    findOne: () => ({ hide: fake.hide, show: fake.show }),
  }
  stage.getStage = () => stage
  const Stage = ({ children, onPointerDown, onPointerMove, onPointerUp, scaleX, name }: any) => {
    fake.scale = scaleX
    // A pointer-down on the stage background (target === stage) starts a marquee in select mode.
    const background = { target: stage, evt: { button: 0 } }
    fake.stages[name] = { down: onPointerDown, move: onPointerMove, up: onPointerUp, background, stage }
    return (
      <div
        data-testid="mock-stage"
        data-sheet={name}
        onMouseDown={(e) => onPointerDown?.({ ...background, evt: { button: e.button } })}
        onMouseMove={() => onPointerMove?.(background)}
        onMouseUp={() => onPointerUp?.(background)}
      >
        {children}
      </div>
    )
  }
  const Group = ({ children }: any) => <div>{children}</div>
  // Konva nodes expose their handlers directly; the same trick lets the test invoke them.
  const Stub = () => null
  return { Stage, Group, Layer: Group, Rect: Stub, Line: Stub, Arrow: Stub, Ellipse: Stub, Image: Stub, Transformer: Stub, Text: Stub }
})
vi.mock('use-image', () => ({ default: () => [null, 'loading'] }))

beforeEach(() => {
  fake.stages = {}
  localStorage.clear()
  Object.defineProperty(window, 'innerWidth', { value: 1400, writable: true, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  fake.stages = {}
  fake.capture.mockClear()
})

const lecture = {
  id: 'lec1',
  discipline_id: 'd1',
  title: 'Кинематика',
  paper_style: 'lined',
  page_count: 2,
  created_at: 'x',
  blocks: [
    {
      id: 'b1', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 56, y: 64, w: 200, h: 40, z_index: 1,
      png_path: 'blocks/a.png', ocr_text: 'F = ma', semantic: 'F = ma', block_type: 'formula', meta: {},
    },
    {
      id: 'b2', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 300, y: 200, w: 180, h: 60, z_index: 2,
      png_path: 'blocks/b.png', ocr_text: 'a = dv/dt', semantic: 'a = dv/dt', block_type: 'formula', meta: {},
    },
  ],
}

function mockServer() {
  const calls: { url: string; method: string; body?: any }[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (url === '/api/lectures/lec1' && method === 'GET') {
      return { ok: true, status: 200, json: async () => lecture }
    }
    if (url.endsWith('/trainer-blocks') && method === 'POST') {
      const body = JSON.parse(String(init?.body))
      return {
        ok: true, status: 201,
        json: async () => ({
          id: 'tb1', lecture_id: 'lec1', scan_id: null, page: body.page, x: body.x, y: body.y, w: body.w, h: body.h,
          z_index: 9, png_path: '', ocr_text: '', semantic: body.title || 'Тренажёр', block_type: 'trainer',
          meta: { trainer_id: 'tr1', kind: body.kind, title: body.title },
        }),
      }
    }
    if (method === 'PATCH') {
      return { ok: true, status: 200, json: async () => ({ ...lecture.blocks[0], ...JSON.parse(String(init?.body)) }) }
    }
    return { ok: true, status: 204, json: async () => undefined }
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

function renderNotebook() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
          <Route path="/lectures/:lectureId/trainers" element={<p>trainers page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

/** Tool buttons live in the tools panel (and its rails); there may be more than one copy. */
function toolButton(name: string) {
  const buttons = screen.getAllByRole('button').filter((b) => b.textContent === name)
  if (buttons.length === 0) throw new Error('tool button not found: ' + name)
  return buttons[0]
}

function zoomLabel() {
  return screen.getAllByText(/^\d+%$/).find((el) => el.tagName === 'SPAN' && el.className.includes('w-10'))!
}

describe('NotebookPage keyboard shortcuts', () => {
  it('switches tools with letter keys and stops on typing in inputs', async () => {
    mockServer()
    renderNotebook()
    await screen.findByText('Кинематика')
    fireEvent.keyDown(window, { key: 'p' })
    await waitFor(() => expect(toolButton('Ручка')).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.keyDown(window, { key: 'v' })
    await waitFor(() => expect(toolButton('Выбор')).toHaveAttribute('aria-pressed', 'true'))
    // typing inside a search/input must not switch tools
    const color = screen.getByLabelText('Цвет рисования')
    color.focus()
    fireEvent.keyDown(color, { key: 'l' })
    expect(toolButton('Линия')).toHaveAttribute('aria-pressed', 'false')
  })

  it('zooms with +/-/0 and navigates pages with PageUp/PageDown', async () => {
    mockServer()
    renderNotebook()
    await screen.findByText('Кинематика')
    expect(zoomLabel()).toHaveTextContent('100%')
    fireEvent.keyDown(window, { key: '+' })
    await waitFor(() => expect(zoomLabel()).toHaveTextContent('110%'))
    fireEvent.keyDown(window, { key: '-' })
    await waitFor(() => expect(zoomLabel()).toHaveTextContent('100%'))
    fireEvent.keyDown(window, { key: '0' })
    expect(screen.getByTestId('zoom-mode-100')).toHaveAttribute('aria-pressed', 'true')
    expect(zoomLabel()).toHaveTextContent('100%')

    expect(screen.getByText(/Стр\. 1 \/ 2/)).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'PageDown' })
    await waitFor(() => expect(screen.getByText(/Стр\. 2 \/ 2/)).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'PageUp' })
    await waitFor(() => expect(screen.getByText(/Стр\. 1 \/ 2/)).toBeInTheDocument())
  })

  it('undoes and redoes a block move with Ctrl+Z / Ctrl+Shift+Z', async () => {
    const calls = mockServer()
    renderNotebook()
    await screen.findByText('Кинематика')
    // select the first block via marquee would be heavy; use tool mode then click through canvas props is not
    // exposed — instead move a selection with the arrow keys after selecting it from the Block tab path.
    // Select via the canvas is simulated by dispatching a marquee over the first block.
    fireEvent.keyDown(window, { key: 'v' })
    // jsdom has no layout, so map sheet pixels -> css px through the scale the Stage received.
    const base = fake.scale
    const h = fake.stages['sheet-0']
    // drag a marquee that comfortably encloses block b1 (56,64,200x40)
    fake.position = { x: 40 * base, y: 50 * base }
    h.down({ ...h.background, evt: { button: 0 } })
    fake.position = { x: 300 * base, y: 130 * base }
    h.up(h.background)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Блок' })).toHaveAttribute('aria-selected', 'true'))
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => {
      const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/blocks/b1')
      expect(patches.at(-1)?.body).toEqual({ x: 61, y: 64 })
    })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => {
      const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/blocks/b1')
      expect(patches.at(-1)?.body).toMatchObject({ x: 56, y: 64 })
    })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true })
    await waitFor(() => {
      const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/blocks/b1')
      expect(patches.at(-1)?.body).toMatchObject({ x: 61, y: 64 })
    })
  })
})

describe('NotebookPage trainer widget on a board region', () => {
  it('selects a region with the trainer tool, creates the block and renders it on the sheet', async () => {
    const calls = mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'Инструменты' }))
    await user.click(toolButton('Тренажёр по фрагменту'))
    const stage = screen.getAllByTestId('mock-stage')[0]
    fake.position = { x: 60, y: 60 }
    fireEvent.mouseDown(stage)
    fake.position = { x: 260, y: 180 }
    fireEvent.mouseMove(stage)
    fireEvent.mouseUp(stage)

    const dialog = await screen.findByRole('dialog', { name: 'Тренажёр по фрагменту' })
    expect(dialog).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Название/), 'Законы Ньютона')
    await user.click(screen.getByRole('button', { name: 'Схема' }))
    await user.click(screen.getByRole('button', { name: 'Создать тренажёр' }))

    await waitFor(() => expect(calls.some((c) => c.url === '/api/lectures/lec1/trainer-blocks' && c.method === 'POST')).toBe(true))
    const body = calls.find((c) => c.url === '/api/lectures/lec1/trainer-blocks')!.body
    // page coordinates are derived from the pointer position / scale; in jsdom the
  // container is window-wide, so the region maps somewhere inside the sheet.
  expect(body).toMatchObject({ page: 0, kind: 'scheme', title: 'Законы Ньютона' })
  expect(body.w).toBeGreaterThan(12)
  expect(body.h).toBeGreaterThan(12)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getAllByText(/Тренажёр/).length).toBeGreaterThan(0)
  })

  it('closes the trainer dialog with Escape', async () => {
    mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'Инструменты' }))
    await user.click(toolButton('Тренажёр по фрагменту'))
    const stage = screen.getAllByTestId('mock-stage')[0]
    fake.position = { x: 60, y: 60 }
    fireEvent.mouseDown(stage)
    fake.position = { x: 260, y: 180 }
    fireEvent.mouseMove(stage)
    fireEvent.mouseUp(stage)
    await screen.findByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('NotebookPage tool buttons', () => {
  it('renders an icon next to each tool label', async () => {
    mockServer()
    renderNotebook()
    await screen.findByText('Кинематика')
    for (const name of ['Выбор', 'Ручка', 'Линия', 'Стрелка', 'Прямоугольник', 'Овал', 'Ластик', 'Тренажёр по фрагменту']) {
      const button = toolButton(name)
      expect(button.querySelector('svg')).not.toBeNull()
      expect(button.textContent).toContain(name)
    }
  })
})

describe('NotebookPage toolbar', () => {
  it('applies fit-width, 100% and sheet zoom modes from the toolbar', async () => {
    mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByTestId('zoom-mode-fit'))
    expect(screen.getByTestId('zoom-mode-fit')).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByTestId('zoom-mode-width'))
    expect(screen.getByTestId('zoom-mode-width')).toHaveAttribute('aria-pressed', 'true')
    expect(zoomLabel()).toHaveTextContent('100%')
  })
})
