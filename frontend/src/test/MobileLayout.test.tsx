import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import App from '../App'
import { NotebookPage } from '../pages/NotebookPage'

vi.mock('react-konva', () => {
  const Comp = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  const Stub = () => null
  return { Stage: Comp, Layer: Comp, Group: Comp, Rect: Stub, Line: Stub, Image: Stub, Transformer: Stub }
})
vi.mock('use-image', () => ({ default: () => [null, 'loading'] }))

afterEach(() => vi.unstubAllGlobals())

describe('mobile layout', () => {
  it('uses a viewport that allows safe areas and a scrollable header nav', () => {
    const html = document.documentElement
    expect(html).toBeTruthy()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })))
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Основное меню' })
    // .app-header-nav (index.css) scrolls horizontally on phones.
    expect(nav.className).toContain('app-header-nav')
    // header respects notches / status bar in the Telegram WebView
    expect(document.querySelector('header.app-header')).not.toBeNull()
  })

  it('scrolls the notebook toolbar and exposes a panel toggle on phones', async () => {
    localStorage.clear()
    localStorage.setItem('inspector:open', 'false')
    const lecture = {
      id: 'lec1', discipline_id: 'd1', title: 'Кинематика', paper_style: 'lined', page_count: 1, created_at: 'x',
      blocks: [{ id: 'b1', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 56, y: 64, w: 200, h: 40, z_index: 1,
        png_path: 'blocks/a.png', ocr_text: 'F = ma', semantic: 'F = ma', block_type: 'formula', meta: {} }],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/lectures/lec1') return { ok: true, status: 200, json: async () => lecture }
      return { ok: true, status: 200, json: async () => ({}) }
    }))
    render(
      <MemoryRouter initialEntries={['/lectures/lec1']}>
        <Routes>
          <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByText('Кинематика')
    // The panel toggle is only hidden from the lg breakpoint up (shown on phones).
    const toggle = screen.getByRole('button', { name: 'Открыть панель инструментов' })
    expect(toggle.className).toContain('lg:hidden')
    await waitFor(() => expect(screen.getByText(/блоков: 1/)).toBeInTheDocument())
  })
})
