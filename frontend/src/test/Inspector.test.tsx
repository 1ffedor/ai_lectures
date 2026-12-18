import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotebookPage } from '../pages/NotebookPage'

vi.mock('react-konva', () => {
  const Comp = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  const Stub = () => null
  return { Stage: Comp, Layer: Comp, Group: Comp, Rect: Stub, Line: Stub, Image: Stub, Transformer: Stub }
})
vi.mock('use-image', () => ({ default: () => [null, 'loading'] }))

const lecture = {
  id: 'lec1',
  discipline_id: 'd1',
  title: 'Кинематика',
  paper_style: 'lined',
  page_count: 1,
  created_at: 'x',
  blocks: [
    {
      id: 'b1', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 56, y: 64, w: 200, h: 40, z_index: 1,
      png_path: 'blocks/a.png', ocr_text: 'F = ma', semantic: 'F = ma', block_type: 'formula', meta: {},
    },
  ],
}

function mockFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/lectures/lec1') return { ok: true, status: 200, json: async () => lecture }
      return { ok: true, status: 200, json: async () => ({}) }
    }),
  )
}

describe('NotebookPage inspector', () => {
  it('renders the inspector panel with tabs and persists its state', async () => {
    localStorage.clear()
    localStorage.setItem('inspector:open', 'true')
    mockFetch()
    render(
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        </Routes>
      </MemoryRouter>,
    )
    // tabs are visible in the inspector
    const toolsTab = await screen.findByRole('tab', { name: 'Инструменты' })
    expect(toolsTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Блок' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'AI-чат' })).toBeInTheDocument()

    // collapse via the header button and verify persistence
    await userEvent.click(screen.getByRole('button', { name: 'Свернуть панель' }))
    await waitFor(() => expect(localStorage.getItem('inspector:open')).toBe('false'))
  })

  it('lists drawing tools inside the Tools tab', async () => {
    localStorage.clear()
    localStorage.setItem('inspector:open', 'true')
    mockFetch()
    render(
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('tab', { name: 'Инструменты' })
    // the drawing tool buttons live in the inspector's tools tab
    expect(screen.getByRole('button', { name: 'Ручка' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ластик' })).toBeInTheDocument()
  })
})
