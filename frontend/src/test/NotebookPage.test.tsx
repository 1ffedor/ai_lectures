import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotebookPage } from '../pages/NotebookPage'

// react-konva renders to <canvas>; jsdom has no 2D context — stub the module.
vi.mock('react-konva', () => {
  const Comp = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  const Stub = () => null
  return {
    Stage: Comp,
    Layer: Comp,
    Group: Comp,
    Rect: Stub,
    Line: Stub,
    Image: Stub,
    Transformer: Stub,
  }
})
vi.mock('use-image', () => ({ default: () => [null, 'loading'] }))

afterEach(() => vi.unstubAllGlobals())

const lecture = {
  id: 'lec1',
  discipline_id: 'd1',
  title: 'Кинематика',
  paper_style: 'lined',
  page_count: 1,
  created_at: 'x',
  blocks: [
    {
      id: 'b1',
      lecture_id: 'lec1',
      scan_id: 's1',
      page: 0,
      x: 56,
      y: 64,
      w: 200,
      h: 40,
      z_index: 1,
      png_path: 'blocks/a.png',
      ocr_text: 'F = ma',
      semantic: 'F = ma',
      block_type: 'formula',
      meta: {},
    },
  ],
}

describe('NotebookPage', () => {
  it('renders lecture, blocks count and paper select', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/lectures/lec1') {
          return { ok: true, status: 200, json: async () => lecture }
        }
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )
    render(
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Кинематика')).toBeInTheDocument())
    expect(screen.getByText(/блоков: 1/)).toBeInTheDocument()
    expect(screen.getByText(/Стр\. 1 \/ 1/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Скачать PDF' })).toHaveAttribute('href', '/api/lectures/lec1/pdf')
  })

  it('renders the infinite drawing board instead of stacked A4 sheets', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ...lecture, page_count: 3 }) })))
    render(<MemoryRouter initialEntries={['/lectures/lec1']}><Routes>
      <Route path="/lectures/:lectureId" element={<NotebookPage />} />
    </Routes></MemoryRouter>)
    await screen.findByText('Кинематика')
    expect(screen.getByText(/Стр\. 1 \/ 3/)).toBeInTheDocument()
    // No A4 sheet captions: the whole gray area is the field.
    expect(screen.queryByText('A4 · 210 × 297 мм')).not.toBeInTheDocument()
    expect(screen.queryByText('Лист 1')).not.toBeInTheDocument()
  })

  it('undoes the last scan via the API and replaces blocks', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/lectures/lec1' && (!init?.method || init.method === 'GET')) {
        return { ok: true, status: 200, json: async () => lecture }
      }
      if (url === '/api/lectures/lec1/undo' && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ reverted: 1, page_count: 1, blocks: [] }),
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByText('Кинематика')
    await user.click(screen.getByText('Отменить сканирование'))
    await waitFor(() => expect(screen.getByText(/блоков: 0/)).toBeInTheDocument())
  })
})
