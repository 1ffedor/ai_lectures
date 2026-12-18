import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SavedTrainersPage } from '../pages/SavedTrainersPage'

describe('SavedTrainersPage', () => {
  it('removes a trainer only after confirmation', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'DELETE'
      ? { ok: true, status: 204 }
      : { ok: true, status: 200, json: async () => [{ trainer_id: 't1', title: 'IRQ', source: 'tokenwave', created_at: '2026-12-18T10:00:00Z' }] })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><SavedTrainersPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить тренажёр IRQ' }))
    expect(fetchMock).not.toHaveBeenCalledWith('/api/trainer/t1', expect.objectContaining({ method: 'DELETE' }))
    fireEvent.click(screen.getByRole('button', { name: 'Удалить тренажёр' }))
    await waitFor(() => expect(screen.queryByText('IRQ')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/trainer/t1', expect.objectContaining({ method: 'DELETE' }))
    vi.unstubAllGlobals()
  })
  it('lists saved applications and opens the stored simulation without generating again', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => [
      { trainer_id: 't1', lecture_id: 'l1', title: 'Контроллер IRQ', source: 'tokenwave', created_at: '2026-12-18T10:00:00Z', image_available: true },
    ] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><SavedTrainersPage /></MemoryRouter>)
    expect(await screen.findByText('Контроллер IRQ')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Открыть тренажёр/ })).toHaveAttribute('href', '/trainer/l1?simulation=t1')
    expect(fetchMock).toHaveBeenCalledWith('/api/trainer/saved', expect.anything())
    vi.unstubAllGlobals()
  })
})
