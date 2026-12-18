import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TokenWave simulation', () => {
  it('starts background generation and reveals the app when it becomes ready', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    let polls = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/trainer/models')) {
        return { ok: true, status: 200, json: async () => ({ models: ['deepseek-flash'], default: 'deepseek-flash', tokenwave: true }) }
      }
      if (url.endsWith('/trainer/simulate')) {
        // returns immediately with a trainer card in the 'generating' state
        return { ok: true, status: 200, json: async () => ({ trainer_id: 't1', status: 'generating', title: 'IRQ', html: '', pending: true }) }
      }
      if (url.endsWith('/trainer/t1/simulation')) {
        polls += 1
        if (polls < 2) {
          return { ok: true, status: 200, json: async () => ({ trainer_id: 't1', status: 'generating', title: 'IRQ', html: '' }) }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            trainer_id: 't1',
            status: 'ready',
            title: 'IRQ',
            html: '<html><head></head><body><script>let state=0</script></body></html>',
          }),
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><TrainerPage /></MemoryRouter>)
    await screen.findByText('Выбрать фото')
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await userEvent.click(screen.getByText('Сделать тренажёр'))

    // card appears immediately while generation continues in the background
    expect(await screen.findByText(/Тренажёр генерируется в фоне/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/trainer/simulate', expect.objectContaining({ method: 'POST' }))

    // polling reveals the finished app
    const iframe = await screen.findByTitle('Интерактивная симуляция', {}, { timeout: 4000 })
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
    expect(iframe.getAttribute('srcdoc')).toContain('Content-Security-Policy')
    await waitFor(() => expect(polls).toBeGreaterThanOrEqual(2))
    vi.unstubAllGlobals()
  })
})
