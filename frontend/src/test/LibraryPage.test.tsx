import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryPage } from '../pages/LibraryPage'

describe('LibraryPage', () => {
  it('renders disciplines and lectures from api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/disciplines') {
          return { ok: true, status: 200, json: async () => [{ id: 'd1', title: 'Физика', description: '', created_at: 'x' }] }
        }
        if (url === '/api/disciplines/d1/lectures') {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: 'l1', discipline_id: 'd1', title: 'Лекция 1', paper_style: 'lined', page_count: 1, created_at: 'x' }],
          }
        }
        return { ok: true, status: 200, json: async () => [] }
      }),
    )
    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Физика')).toBeInTheDocument())
    expect(screen.getByText('Лекция 1')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
