import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TokenWave simulation', () => {
  it('renders the generated application inline instead of a sandboxed iframe', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => url.includes('/trainer/models')
        ? { models: ['deepseek-flash'], default: 'deepseek-flash', tokenwave: true }
        : {
            trainer_id: 't1',
            title: 'IRQ',
            html: '<!doctype html><html><head><style>.x{color:red}</style></head><body><p id="x">IRQ</p><script>window.__ran = true</script></body></html>',
          },
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><TrainerPage /></MemoryRouter>)
    await screen.findByText('Выбрать фото')
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await userEvent.click(screen.getByText('Сделать тренажёр'))
    const host = await screen.findByTestId('simulation-host')
    // No iframe: the simulation lives inline as part of the page.
    expect(document.querySelector('iframe')).toBeNull()
    expect(host.shadowRoot).not.toBeNull()
    expect(host.shadowRoot?.querySelector('#x')?.textContent).toBe('IRQ')
    expect(fetchMock).toHaveBeenCalledWith('/api/trainer/simulate', expect.objectContaining({ method: 'POST' }))
    vi.unstubAllGlobals()
  })
})
