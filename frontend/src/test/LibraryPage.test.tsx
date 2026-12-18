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
})
