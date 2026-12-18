import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'
import { QuizWidget, MatchWidget, OrderWidget } from '../components/trainer/widgets'

describe('TrainerPage', () => {
  it('analyzes a photo and renders the generated trainer', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.includes('/trainer/simulate')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trainer_id: 't1',
              title: 'Прерывания в i8086',
              html: '<html><head><title>Прерывания</title></head><body><button>IRQ</button><script>let state=0</script></body></html>',
            }),
          }
        }
        if (url.includes('/trainer/t1/answer')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trainer_id: 't1',
              status: 'ready',
              source: 'llm',
              config: {
                title: 'Тренажёр: прерывания',
                widgets: [
                  {
                    id: 'w1',
                    type: 'quiz',
                    questions: [
                      {
                        question: 'Что такое IRQ?',
                        options: ['Линия запроса', 'Регистр'],
                        correct: 0,
                      },
                    ],
                  },
                ],
              },
            }),
          }
        }
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )

    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <TrainerPage />
      </MemoryRouter>,
    )

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await user.click(screen.getByText('Сделать тренажёр'))

    await waitFor(() => expect(screen.getByText('Прерывания в i8086')).toBeInTheDocument())
    expect(screen.getByTitle('Интерактивная симуляция')).toHaveAttribute('sandbox', 'allow-scripts')
    expect(screen.getByTitle('Интерактивная симуляция').getAttribute('srcdoc')).toContain('Content-Security-Policy')
    expect(screen.queryByText('Кому?')).not.toBeInTheDocument()
    expect(calls.some((u) => u.includes('/trainer/simulate'))).toBe(true)
    expect(calls.some((u) => u.includes('/trainer/t1/answer'))).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('widgets', () => {
  it('quiz scores correct answers', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(
      <QuizWidget
        widget={{
          id: 'w1',
          type: 'quiz',
          questions: [
            { question: 'Q1?', options: ['A', 'B'], correct: 1, explanation: 'B верно' },
          ],
        }}
        onDone={onDone}
      />,
    )
    await user.click(screen.getByText('B'))
    await user.click(screen.getByText('Проверить'))
    expect(screen.getByText('Результат: 1 из 1')).toBeInTheDocument()
    expect(onDone).toHaveBeenCalledWith({ correct: 1, total: 1 })
  })

  it('order widget counts matching positions', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(
      <OrderWidget
        widget={{ id: 'o1', type: 'order', items: ['first', 'second'] }}
        onDone={onDone}
      />,
    )
    await user.click(screen.getByText('Проверить'))
    expect(onDone).toHaveBeenCalled()
    expect(screen.getByText(/Совпало позиций: \d из 2/)).toBeInTheDocument()
  })

  it('match widget reports when all pairs matched', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(
      <MatchWidget
        widget={{
          id: 'm1',
          type: 'match',
          pairs: [{ left: 'irq0', right: 'Клавиатура' }],
        }}
        onDone={onDone}
      />,
    )
    await user.click(screen.getByText('irq0'))
    await user.click(screen.getByText('Клавиатура'))
    expect(onDone).toHaveBeenCalledWith({ correct: 1, total: 1 })
  })
})
