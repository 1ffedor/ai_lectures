import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ScanPage } from '../pages/ScanPage'

afterEach(() => vi.unstubAllGlobals())

describe('ScanPage', () => {
  it('shows the sync plan after a photo is analysed', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/scan/preview')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            scan_id: 's1',
            blocks_found: 2,
            preview_url: '/api/files/scans/s1/processed',
            plan: [
              {
                action: 'add',
                confidence: 1,
                new: { x: 0, y: 0, w: 100, h: 20, ocr_text: 'F = ma', semantic: 'F = ma' },
              },
              { action: 'keep', block_id: 'b0', confidence: 1 },
            ],
          }),
        }
      }
      return { ok: true, status: 200, json: async () => [] }
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => undefined,
    })

    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/lectures/lec1/scan']}>
        <Routes>
          <Route path="/lectures/:lectureId/scan" element={<ScanPage />} />
        </Routes>
      </MemoryRouter>,
    )

    const hidden = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(hidden, new File(['png'], 'board.png', { type: 'image/png' }))

    await user.click(screen.getByText('Обработать'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(await screen.findByText('Найдено фрагментов: 2')).toBeInTheDocument()
    expect(screen.getByText('Добавить')).toBeInTheDocument()
    expect(screen.getByText('Оставить как есть')).toBeInTheDocument()
    expect(screen.getByText(/После обработки/)).toBeInTheDocument()
  })
})
