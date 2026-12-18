import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SchedulePage } from '../pages/SchedulePage'
import { ToastProvider } from '../components/ui/Toast'

function renderPage() {
  return render(
    <ToastProvider>
      <MemoryRouter>
        <SchedulePage />
      </MemoryRouter>
    </ToastProvider>,
  )
}

describe('SchedulePage', () => {
  it('imports a schedule by URL and shows subjects and entries', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/api/schedule/import')
      const body = JSON.parse(String(init?.body))
      expect(body.url).toBe('https://example.com/schedule.ics')
      return {
        ok: true,
        status: 200,
        json: async () => ({
          entries: [
            { title: 'Матан', starts_at: '2026-01-12T09:00:00', ends_at: '2026-01-12T10:30:00', location: 'А-1', description: '', subject: 'Математика' },
          ],
          subjects: ['Математика'],
          created: [{ id: 'd1', title: 'Математика', description: '', created_at: 'x' }],
          existing: [],
        }),
      }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    fireEvent.change(screen.getByLabelText('Ссылка на расписание'), { target: { value: 'https://example.com/schedule.ics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'Математика' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Математика' })).toHaveAttribute('href', '/')
    expect(screen.getAllByText('Математика').length).toBeGreaterThan(0)
    expect(fetchMock).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('imports a schedule from a file', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('/api/schedule/upload')
      expect(init?.body).toBeInstanceOf(FormData)
      return {
        ok: true,
        status: 200,
        json: async () => ({
          entries: [],
          subjects: ['Физика'],
          created: [{ id: 'd1', title: 'Физика', description: '', created_at: 'x' }],
          existing: [],
        }),
      }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    const file = new File(['BEGIN:VCALENDAR'], 'schedule.ics', { type: 'text/calendar' })
    fireEvent.change(screen.getByLabelText('Файл расписания'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByRole('link', { name: 'Физика' })).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('shows an error when the import fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, statusText: 'Bad Request', json: async () => ({ detail: 'Не удалось распознать расписание' }) })))
    renderPage()
    fireEvent.change(screen.getByLabelText('Ссылка на расписание'), { target: { value: 'https://example.com/bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось распознать расписание')
    vi.unstubAllGlobals()
  })

  it('groups entries by weekday and filters by day', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        entries: [
          { title: 'Матан', starts_at: '2026-01-12T09:00:00', ends_at: '', location: '', description: '', subject: 'Математика' },
          { title: 'Физика', starts_at: '2026-01-13T11:00:00', ends_at: '', location: '', description: '', subject: 'Физика' },
        ],
        subjects: ['Математика', 'Физика'],
        created: [],
        existing: [],
      }),
    })))
    renderPage()
    fireEvent.change(screen.getByLabelText('Ссылка на расписание'), { target: { value: 'https://example.com/s' } })
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить' }))
    await waitFor(() => expect(screen.getAllByText('Математика').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Физика').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Пн' }))
    expect(screen.getAllByText('Математика').length).toBeGreaterThan(0)
    // The day filter narrows the schedule entries, not the imported subject chips.
    const scheduleList = screen.getAllByRole('listitem')
    expect(scheduleList.some((li) => li.textContent?.includes('Математика'))).toBe(true)
    expect(scheduleList.some((li) => li.textContent?.includes('Физика'))).toBe(false)
    vi.unstubAllGlobals()
  })
})
