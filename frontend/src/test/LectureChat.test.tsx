import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LectureChat } from '../components/LectureChat'

describe('LectureChat', () => {
  it('sends an attached region with a question and displays the response', async () => {
    const image = 'data:image/jpeg;base64,dGVzdA=='
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ answer: 'Это команда EOI.', model: 'deepseek-flash' }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<LectureChat lectureId="lecture1" page={0} region={{ page: 1, image }} visible selecting={false}
      onSelectRegion={vi.fn()} onClearRegion={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Вопрос DeepSeek' }), { target: { value: 'Что делает команда?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    await waitFor(() => expect(screen.getByText('Это команда EOI.')).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/lectures/lecture1/chat', expect.objectContaining({
      body: JSON.stringify({ question: 'Что делает команда?', page: 1, history: [], image }),
    }))
    vi.unstubAllGlobals()
  })
})
