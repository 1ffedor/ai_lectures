import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SavedTrainersPage } from '../pages/SavedTrainersPage'

describe('SavedTrainersPage — background generation cards', () => {
  it('shows a generating card with a spinner, then refreshes to ready', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      const list = calls === 1
        ? [{ trainer_id: 't1', lecture_id: 'l1', title: 'Контроллер IRQ', source: 'tokenwave', status: 'generating', created_at: '2026-12-18T10:00:00Z', image_available: false }]
        : [{ trainer_id: 't1', lecture_id: 'l1', title: 'Контроллер IRQ', source: 'tokenwave', status: 'ready', created_at: '2026-12-18T10:00:00Z', image_available: false }]
      return { ok: true, status: 200, json: async () => list }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><SavedTrainersPage /></MemoryRouter>)

    // the card exists immediately with a "generating" badge and disabled action
    expect(await screen.findByText('Контроллер IRQ')).toBeInTheDocument()
    expect(screen.getByText(/генерируется/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Открыть тренажёр/ })).not.toBeInTheDocument()

    // auto-refresh turns it into an openable trainer
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 5000 })
    expect(await screen.findByRole('link', { name: /Открыть тренажёр/ })).toHaveAttribute('href', '/trainer/l1?simulation=t1')
    vi.unstubAllGlobals()
  })

  it('offers retry for a failed generation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => [{ trainer_id: 't2', lecture_id: 'l1', title: 'Схема', source: 'tokenwave', status: 'error', created_at: '2026-12-18T10:00:00Z', image_available: false }],
    })))
    render(<MemoryRouter><SavedTrainersPage /></MemoryRouter>)
    expect(await screen.findByText('Схема')).toBeInTheDocument()
    expect(screen.getByText('ошибка')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Попробовать снова/ })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
