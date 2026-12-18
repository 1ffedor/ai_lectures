import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TrainerPage', () => {
  it('analyzes a photo and renders the generated app in a sandboxed iframe', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const calls: string[] = []
    const doc = '<!doctype html><html><body><div id="g"></div><script>window.__x=1</script></body></html>'

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.includes('/trainer/analyze')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trainer_id: 't1',
              topic: 'Прерывания в i8086',
              summary: 'IRR/IMR/ISR',
              questions: [{ id: 'focus', question: 'Что важнее?', options: ['прерывания', 'регистры'], allow_custom: true }],
              source: 'llm',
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
              app: {
                title: 'Виртуальный i8086',
                description: 'Вводи команды и смотри регистры',
                type: 'virtual_device',
                html: '<div id="root"></div>',
                css: 'body{background:#111}',
                javascript: 'console.log(1)',
              },
              document: doc,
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
    await user.click(screen.getByText('Сделать модель'))

    await waitFor(() => expect(screen.getByText('Прерывания в i8086')).toBeInTheDocument())
    // free-form answer field is present next to options
    expect(screen.getByPlaceholderText('или впиши свой вариант…')).toBeInTheDocument()

    await user.click(screen.getByText('Собрать модель'))
    await waitFor(() => expect(screen.getByText('Виртуальный i8086')).toBeInTheDocument())

    const frame = screen.getByTestId('trainer-app-frame') as HTMLIFrameElement
    expect(frame.getAttribute('srcdoc')).toBe(doc)
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(calls.some((u) => u.includes('/trainer/analyze'))).toBe(true)
    expect(calls.some((u) => u.includes('/trainer/t1/answer'))).toBe(true)
    vi.unstubAllGlobals()
  })
})
