import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  panX: 0,
  panY: 0,
}))

vi.mock('react-konva', () => {
  const stage: any = {
    getPointerPosition: () => fake.position,
    toDataURL: fake.capture,
    findOne: () => ({ hide: fake.hide, show: fake.show }),
  }
  stage.getStage = () => stage
  const Stage = ({ children, onPointerDown, onPointerMove, onPointerUp, scaleX, name, x, y }: any) => {
    fake.scale = scaleX
    fake.panX = x
    fake.panY = y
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

/** World (board) coordinates -> screen CSS px for the current camera. */
function onBoard(wx: number, wy: number) {
  return { x: wx * fake.scale + fake.panX, y: wy * fake.scale + fake.panY }
}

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

function mockServer(options: { trainerBlock?: boolean } = {}) {
  const calls: { url: string; method: string; body?: any }[] = []
  const blocks = [...lecture.blocks]
  if (options.trainerBlock) {
    blocks.push({
      id: 'tb0', lecture_id: 'lec1', scan_id: null, page: 0, x: 400, y: 400, w: 180, h: 100, z_index: 5,
      png_path: '', ocr_text: '', semantic: 'Тренажёр', block_type: 'trainer',
      meta: { trainer_id: 'tr0', kind: 'simulation', title: 'Старый тренажёр' },
    } as any)
  }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (url === '/api/lectures/lec1' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ ...lecture, blocks }) }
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
    if (url === '/api/trainer/tr1/simulate' && method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ trainer_id: 'tr1', status: 'generating', title: 'Тренажёр', html: '', pending: true }) }
    }
    if (url === '/api/trainer/tr1/simulation' && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({
          trainer_id: 'tr1', status: 'ready', title: 'F = ma', html: '<!doctype html><html><body><p>F = ma</p></body></html>',
          progress: { chars: 42, stage: 'Готово' },
        }),
      }
    }
    if (url === '/api/trainer/tr0/simulate' && method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ trainer_id: 'tr0', status: 'generating', title: 'Старый', html: '', pending: true }) }
    }
    if (url === '/api/trainer/tr0/simulation' && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({ trainer_id: 'tr0', status: 'generating', title: 'Старый', html: '', draft_html: '<p>…</p>', draft_chars: 8, progress: { chars: 8, stage: 'Пишем разметку…' } }),
      }
    }
    if (url === '/api/lectures/lec1/chat' && method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ answer: 'F = ma', model: 'deepseek-flash' }) }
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
    const h = fake.stages['board']
    // drag a marquee that comfortably encloses block b1 (56,64,200x40)
    fake.position = onBoard(40, 50)
    h.down({ ...h.background, evt: { button: 0 } })
    fake.position = onBoard(300, 130)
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
  /** Drag a rectangle with the region tool on the first sheet. */
  function dragRegion() {
    const stage = screen.getAllByTestId('mock-stage')[0]
    fake.position = onBoard(60, 60)
    fireEvent.mouseDown(stage)
    fake.position = onBoard(260, 180)
    fireEvent.mouseMove(stage)
    fireEvent.mouseUp(stage)
  }

  it('selects a region, offers two actions and creates an inline trainer that appears on the board', async () => {
    const calls = mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'AI-чат' }))
    await user.click(screen.getByRole('button', { name: '▧ Выделить область на лекции' }))
    dragRegion()

    const actions = await screen.findByRole('dialog', { name: 'Действия с выделенным фрагментом' })
    expect(actions).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Сделать тренажёр' }))

    const dialog = await screen.findByRole('dialog', { name: 'Тренажёр по фрагменту' })
    expect(dialog).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Название/), 'Законы Ньютона')
    await user.click(screen.getByRole('button', { name: 'Схема' }))
    await user.click(screen.getByRole('button', { name: 'Создать тренажёр' }))

    await waitFor(() => expect(calls.some((c) => c.url === '/api/lectures/lec1/trainer-blocks' && c.method === 'POST')).toBe(true))
    const body = calls.find((c) => c.url === '/api/lectures/lec1/trainer-blocks')!.body
    expect(body).toMatchObject({ page: 0, kind: 'scheme', title: 'Законы Ньютона' })
    expect(body.w).toBeGreaterThan(12)
    expect(body.h).toBeGreaterThan(12)
    expect(body.image).toBe('data:image/jpeg;base64,region')

    // the trainer opens right on the board: generation starts and the HTML app is rendered inline
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Тренажёр по фрагменту' })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('trainer-overlay')).toBeInTheDocument())
    expect(calls.some((c) => c.url === '/api/trainer/tr1/simulate' && c.method === 'POST')).toBe(true)
    await waitFor(() => expect(screen.getByTestId('simulation-host')).toBeInTheDocument(), { timeout: 4000 })
  })

  it('asks the AI chat about the selected region instead of making a trainer', async () => {
    mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'AI-чат' }))
    await user.click(screen.getByRole('button', { name: /Выделить область на лекции/ }))
    dragRegion()
    await user.click(await screen.findByRole('button', { name: 'Задать вопрос' }))
    expect(await screen.findByAltText('Выделенная область')).toBeInTheDocument()
    expect(screen.queryByTestId('trainer-overlay')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'AI-чат' })).toHaveAttribute('aria-selected', 'true')
  })

  it('closes the selection actions with Escape', async () => {
    mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'AI-чат' }))
    await user.click(screen.getByRole('button', { name: '▧ Выделить область на лекции' }))
    dragRegion()
    await screen.findByRole('dialog', { name: 'Действия с выделенным фрагментом' })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Действия с выделенным фрагментом' })).not.toBeInTheDocument())
  })

  it('offers question and trainer actions on a selected text block', async () => {
    const calls = mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    fireEvent.keyDown(window, { key: 'v' })
    const h = fake.stages['board']
    fake.position = onBoard(40, 50)
    h.down({ ...h.background, evt: { button: 0 } })
    fake.position = onBoard(300, 130)
    h.up(h.background)
    // the block inspector shows both actions for a text block
    expect(await screen.findByRole('button', { name: 'Сделать тренажёр' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Задать вопрос' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Задать вопрос' }))
    expect(await screen.findByRole('tab', { name: 'AI-чат' })).toHaveAttribute('aria-selected', 'true')
    // the block image is fetched to crop the fragment for the chat
    expect(calls.some((c) => c.url === '/api/blocks/b1/image' && c.method === 'GET')).toBe(true)
  })

  it('shows the trainer as generating while it is created on the board and lists it among trainers', async () => {
    const calls = mockServer()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    await user.click(screen.getByRole('tab', { name: 'AI-чат' }))
    await user.click(screen.getByRole('button', { name: '▧ Выделить область на лекции' }))
    dragRegion()
    await user.click(await screen.findByRole('button', { name: 'Сделать тренажёр' }))
    await screen.findByRole('dialog', { name: 'Тренажёр по фрагменту' })
    await user.type(screen.getByLabelText(/Название/), 'F = ma')
    await user.click(screen.getByRole('button', { name: 'Создать тренажёр' }))

    // immediately after creation the trainer is open and reported as generating
    const overlay = await screen.findByTestId('trainer-overlay')
    expect(within(overlay).getByTestId('trainer-status')).toHaveTextContent(/генерируется/)
    await waitFor(() => expect(calls.some((c) => c.url === '/api/trainer/tr1/simulate' && c.method === 'POST')).toBe(true))
    // the saved trainers list is reachable from the lecture and gets its own request
    expect(screen.getByRole('link', { name: 'Тренажёры' })).toHaveAttribute('href', '/lectures/lec1/trainers')
    // once the app is ready, the status switches to ready
    await waitFor(() => expect(within(overlay).getByTestId('trainer-status')).toHaveTextContent('готов'), { timeout: 4000 })
  })

  it('renders the draft progress of a trainer block opened on the board', async () => {
    mockServer({ trainerBlock: true })
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')
    // select the trainer widget by marquee and open it from the inspector
    const h = fake.stages['board']
    fake.position = onBoard(380, 380)
    h.down({ ...h.background, evt: { button: 0 } })
    fake.position = onBoard(600, 520)
    h.up(h.background)
    await user.click(await screen.findByRole('button', { name: 'Открыть тренажёр' }))
    const overlay = await screen.findByTestId('trainer-overlay')
    expect(overlay).toBeInTheDocument()
    expect(await within(overlay).findByText(/Собираем тренажёр/)).toBeInTheDocument()
    await user.click(within(overlay).getByRole('button', { name: 'Закрыть тренажёр' }))
    await waitFor(() => expect(screen.queryByTestId('trainer-overlay')).not.toBeInTheDocument())
  })
})

describe('NotebookPage tool buttons', () => {
  it('renders an icon next to each tool label', async () => {
    mockServer()
    renderNotebook()
    await screen.findByText('Кинематика')
    for (const name of ['Выбор', 'Ручка', 'Линия', 'Стрелка', 'Прямоугольник', 'Овал', 'Ластик']) {
      const button = toolButton(name)
      expect(button.querySelector('svg')).not.toBeNull()
      expect(button.textContent).toContain(name)
    }
    expect(screen.queryByRole('button', { name: 'Тренажёр по фрагменту' })).not.toBeInTheDocument()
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
