import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryPage } from '../pages/LibraryPage'

describe('LibraryPage', () => {
  it('deletes a discipline only after confirming and leaves other disciplines', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return { ok: true, status: 204 }
      if (url === '/api/disciplines') return { ok: true, status: 200, json: async () => [{ id: 'd1', title: 'Физика' }, { id: 'd2', title: 'Математика' }] }
      return { ok: true, status: 200, json: async () => [] }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><LibraryPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить дисциплину Физика' }))
    expect(screen.getByText(/все её лекции/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/disciplines/d1', expect.objectContaining({ method: 'DELETE' }))
    fireEvent.click(screen.getByRole('button', { name: 'Удалить дисциплину' }))
    await waitFor(() => expect(screen.queryByText('Физика')).not.toBeInTheDocument())
    expect(screen.getByText('Математика')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/disciplines/d1', expect.objectContaining({ method: 'DELETE' }))
    vi.unstubAllGlobals()
  })
  it('deletes only the confirmed lecture', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return { ok: true, status: 204 }
      if (url === '/api/disciplines') return { ok: true, status: 200, json: async () => [{ id: 'd1', title: 'Физика' }] }
      return { ok: true, status: 200, json: async () => [{ id: 'l1', discipline_id: 'd1', title: 'Механика' }] }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><LibraryPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить лекцию Механика' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/lectures/l1', expect.objectContaining({ method: 'DELETE' }))
    fireEvent.click(screen.getByRole('button', { name: 'Удалить лекцию' }))
    await waitFor(() => expect(screen.queryByText('Механика')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/lectures/l1', expect.objectContaining({ method: 'DELETE' }))
    vi.unstubAllGlobals()
  })
  it('creates a lecture using the inline form', async () => {
    const discipline = { id: 'd1', title: 'Физика', description: '', created_at: 'x' }
    const lectures: object[] = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/disciplines') return { ok: true, status: 200, json: async () => [discipline] }
      if (init?.method === 'POST') {
        const lecture = { id: 'l1', discipline_id: 'd1', title: JSON.parse(String(init.body)).title }
        lectures.push(lecture)
        return { ok: true, status: 200, json: async () => lecture }
      }
      return { ok: true, status: 200, json: async () => lectures }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><LibraryPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: '+ лекция' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Название лекции' }), { target: { value: 'Механика' } })
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(await screen.findByText('Механика')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/disciplines/d1/lectures', expect.objectContaining({ method: 'POST' }))
    vi.unstubAllGlobals()
  })
  it('renders disciplines and lectures from api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/disciplines') {
          return { ok: true, status: 200, json: async () => [{ id: 'd1', title: 'Физика', description: '', created_at: 'x' }] }
        }
        if (url === '/api/disciplines/d1/lectures') {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: 'l1', discipline_id: 'd1', title: 'Лекция 1', paper_style: 'lined', page_count: 1, created_at: 'x' }],
          }
        }
        return { ok: true, status: 200, json: async () => [] }
      }),
    )
    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Физика')).toBeInTheDocument())
    expect(screen.getByText('Лекция 1')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('renders brand-style cards: monogram, counts, primary action and lecture menu', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/disciplines') {
          return { ok: true, status: 200, json: async () => [{ id: 'd1', title: 'физика', description: '', created_at: 'x' }] }
        }
        if (url === '/api/disciplines/d1/lectures') {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: 'l1', discipline_id: 'd1', title: 'Механика', paper_style: 'lined', page_count: 3, created_at: 'x' }],
          }
        }
        return { ok: true, status: 200, json: async () => [] }
      }),
    )
    render(<MemoryRouter><LibraryPage /></MemoryRouter>)
    await screen.findByText('Механика')
    // monogram letter from the discipline title, rendered as a brand tile
    expect(screen.getByText('Ф')).toBeInTheDocument()
    expect(screen.getByText('1 лекция')).toBeInTheDocument()
    expect(screen.getByText(/Листов: 3/)).toBeInTheDocument()
    // primary action leads to the notebook; secondary ones live in the ⋯ menu
    expect(screen.getByRole('link', { name: 'Открыть' })).toHaveAttribute('href', '/lectures/l1')
    const trigger = screen.getByRole('button', { name: 'Другие действия: Механика' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Сканировать доску' })).toHaveAttribute('href', '/lectures/l1/scan')
    expect(screen.getByRole('menuitem', { name: 'Сохранённые тренажёры' })).toBeInTheDocument()
    // Escape closes the menu
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    // a click outside closes it too
    fireEvent.click(trigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    // department link in the hero
    expect(screen.getByRole('link', { name: 'Кафедра ИУ-3' })).toHaveAttribute('href', 'https://www.itbmstu.ru/')
    vi.unstubAllGlobals()
  })

  it('shows a brand empty state with a CTA to the new discipline field', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })))
    render(<MemoryRouter><LibraryPage /></MemoryRouter>)
    expect(await screen.findByText('Пока пусто')).toBeInTheDocument()
    const cta = screen.getByRole('link', { name: 'Создать первую дисциплину' })
    fireEvent.click(cta)
    expect(screen.getByLabelText('Название новой дисциплины')).toHaveFocus()
    vi.unstubAllGlobals()
  })
})
