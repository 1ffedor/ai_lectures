import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TokenWave simulation — streaming draft preview', () => {
  it('shows the partial draft inline and the progress log while generating', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const draft = '<!doctype html><html><head><title>IRQ</title></head><body><p id="ping">черновик</p><script>window.__draft = true</script></body></html>'
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/trainer/models')) {
        return { ok: true, status: 200, json: async () => ({ models: ['deepseek-flash'], default: 'deepseek-flash', tokenwave: true }) }
      }
      if (url.endsWith('/trainer/simulate')) {
        return { ok: true, status: 200, json: async () => ({ trainer_id: 't1', status: 'generating', title: 'IRQ', html: '', pending: true }) }
      }
      if (url.endsWith('/trainer/t1/simulation')) {
        // still generating, but the streamed partial draft is available
        return {
          ok: true, status: 200,
          json: async () => ({
            trainer_id: 't1', status: 'generating', title: 'IRQ', html: '',
            draft_html: draft, draft_chars: draft.length,
            progress: { chars: draft.length, stage: 'Пишем логику (JavaScript)…' },
            events: [{ t: 0, stage: 'Отправляем фото модели…', chars: 0 }, { t: 2.4, stage: 'Пишем логику (JavaScript)…', chars: draft.length }],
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

    // the draft preview appears inline while the status is still "generating"
    expect(await screen.findByText(/Предпросмотр/)).toBeInTheDocument()
    const host = await screen.findByTestId('simulation-host')
    await waitFor(() => expect(host.shadowRoot?.querySelector('#ping')?.textContent).toBe('черновик'))
    expect(document.querySelector('iframe')).toBeNull()
    // the side log shows stages and the character counter
    const log = await screen.findByTestId('generation-log')
    expect(log.textContent).toContain('Пишем логику')
    expect(log.textContent).toContain('Отправляем фото модели')
    expect(screen.getByTestId('generation-chars').textContent).not.toBe('0')
    vi.unstubAllGlobals()
  })
})
