import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotebookPage } from '../pages/NotebookPage'

// Konva renders to canvas; stub it and capture the Text nodes that carry OCR text.
vi.mock('react-konva', () => {
  const Comp = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  const Stub = () => null
  const Text = ({ text }: { text?: string }) => (text ? <span data-testid="konva-text">{text}</span> : null)
  return { Stage: Comp, Layer: Comp, Group: Comp, Rect: Stub, Line: Stub, Image: Stub, Transformer: Stub, Text, Arrow: Stub, Ellipse: Stub }
})
vi.mock('use-image', () => ({ default: () => [null, 'loading'] }))

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

const lecture = {
  id: 'lec1', discipline_id: 'd1', title: 'Кинематика', paper_style: 'lined', page_count: 1, created_at: 'x',
  blocks: [
    { id: 'b1', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 56, y: 64, w: 200, h: 40, z_index: 1,
      png_path: 'blocks/a.png', ocr_text: 'F = ma', semantic: 'F = ma', block_type: 'formula', meta: {} },
    { id: 'b2', lecture_id: 'lec1', scan_id: 's1', page: 0, x: 56, y: 140, w: 200, h: 80, z_index: 1,
      png_path: 'blocks/d.png', ocr_text: '', semantic: 'График', block_type: 'drawing', meta: {} },
  ],
}

function mockFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/lectures/lec1') return { ok: true, status: 200, json: async () => lecture }
    return { ok: true, status: 200, json: async () => ({}) }
  }))
}

function renderNotebook() {
  render(
    <MemoryRouter initialEntries={['/lectures/lec1']}>
      <Routes>
        <Route path="/lectures/:lectureId" element={<NotebookPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('notebook view style (#49)', () => {
  it('shows handwriting by default, then renders OCR text in text mode and persists it', async () => {
    mockFetch()
    const user = userEvent.setup()
    renderNotebook()
    await screen.findByText('Кинематика')

    // default: handwriting — no typed text is rendered
    expect(screen.queryByTestId('konva-text')).not.toBeInTheDocument()
    expect(screen.getByTestId('view-style-handwriting')).toHaveAttribute('aria-pressed', 'true')

    // switch to text mode -> OCR/semantic text becomes typed text
    await user.click(screen.getByTestId('view-style-text'))
    await waitFor(() => expect(screen.getAllByTestId('konva-text').length).toBeGreaterThanOrEqual(1))
    expect(screen.getAllByTestId('konva-text').map((el) => el.textContent)).toContain('F = ma')
    expect(localStorage.getItem('notebook-view-style')).toBe('text')
    expect(screen.getByTestId('view-style-text')).toHaveAttribute('aria-pressed', 'true')

    // mixed: text/формула stays text, drawing stays image (only the formula renders as text)
    await user.click(screen.getByTestId('view-style-mixed'))
    await waitFor(() => expect(screen.getAllByTestId('konva-text')).toHaveLength(1))
    expect(screen.getByTestId('konva-text')).toHaveTextContent('F = ma')
  })
})
