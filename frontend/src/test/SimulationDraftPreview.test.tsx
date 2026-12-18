import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TokenWave simulation — streaming draft preview', () => {
  it('shows the partial draft HTML while the model is still generating', async () => {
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
        return { ok: true, status: 200, json: async () => ({ trainer_id: 't1', status: 'generating', title: 'IRQ', html: '', draft_html: draft, draft_chars: draft.length }) }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><TrainerPage /></MemoryRouter>)
    await screen.findByText('Выбрать фото')
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await userEvent.click(screen.getByText('Сделать тренажёр'))

    // the draft preview appears while the status is still "generating"
    expect(await screen.findByText(/Предпросмотр/)).toBeInTheDocument()
    const draftFrame = await screen.findByTitle('Предпросмотр симуляции')
    expect(draftFrame.getAttribute('srcdoc')).toContain('черновик')
    expect(draftFrame.getAttribute('srcdoc')).toContain('Content-Security-Policy')
    expect(screen.getByText(/получено/i)).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
