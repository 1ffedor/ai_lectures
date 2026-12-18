import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { SimulationTrainerPage } from '../pages/SimulationTrainerPage'

afterEach(() => vi.unstubAllGlobals())

function pasteImageFile(file: File, target: Document | Element | Node | Window = window) {
  fireEvent.paste(target, {
    clipboardData: {
      items: [
        {
          kind: 'file',
          type: file.type,
          getAsFile: () => file,
        },
      ],
    },
  })
}

describe('trainer accepts a pasted image (Ctrl+V)', () => {
  it('previews and generates from an image pasted from the clipboard', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ trainer_id: 't1', title: 'IRQ', html: '<html><head></head><body></body></html>' }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(
      <MemoryRouter initialEntries={['/trainer']}>
        <Routes>
          <Route path="/trainer" element={<SimulationTrainerPage />} />
        </Routes>
      </MemoryRouter>,
    )

    // paste an image from the clipboard (no file input involved)
    pasteImageFile(new File(['x'], '', { type: 'image/png' }))

    const generate = await screen.findByText('Сделать тренажёр')
    await fireEvent.click(generate)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/trainer/simulate', expect.objectContaining({ method: 'POST' })))
  })
})
