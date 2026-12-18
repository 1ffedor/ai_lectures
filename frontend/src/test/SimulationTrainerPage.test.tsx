import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TokenWave simulation', () => {
  it('generates a sandboxed application directly from the photograph', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => url.includes('/trainer/models')
        ? { models: ['deepseek-flash'], default: 'deepseek-flash', tokenwave: true }
        : { trainer_id: 't1', title: 'IRQ', html: '<html><head></head><body><script>let state=0</script></body></html>' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><TrainerPage /></MemoryRouter>)
    await screen.findByText('Выбрать фото')
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await userEvent.click(screen.getByText('Сделать тренажёр'))
    const iframe = await screen.findByTitle('Интерактивная симуляция')
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
    expect(iframe.getAttribute('srcdoc')).toContain('Content-Security-Policy')
    expect(fetchMock).toHaveBeenCalledWith('/api/trainer/simulate', expect.objectContaining({ method: 'POST' }))
    vi.unstubAllGlobals()
  })
})
