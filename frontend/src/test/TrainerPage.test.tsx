import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TrainerPage } from '../pages/TrainerPage'

describe('TrainerPage', () => {
  it('analyzes a photo and renders the generated app inline via Shadow DOM', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const calls: string[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.includes('/trainer/models')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ models: ['deepseek-flash', 'gpt-6.3-astra'], default: 'deepseek-flash' }),
          }
        }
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
                html: '<div id="root"><p id="out">0</p></div>',
                css: '#root{color:rgb(1,2,3)}',
                javascript: "document.getElementById('out').textContent = '42'",
              },
              document: '<unused>',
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

    // model selector loaded from /api/trainer/models
    await waitFor(() => expect(screen.getByTestId('trainer-model-select')).toBeInTheDocument())

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['x'], 'board.png', { type: 'image/png' }))
    await user.click(screen.getByText('Сделать модель'))

    await waitFor(() => expect(screen.getByText('Прерывания в i8086')).toBeInTheDocument())
    expect(screen.getByPlaceholderText('или впиши свой вариант…')).toBeInTheDocument()

    await user.click(screen.getByText('Собрать модель'))
    await waitFor(() => expect(screen.getByText('Виртуальный i8086')).toBeInTheDocument())

    // the app is rendered inline into a shadow root and its JS ran
    const host = screen.getByTestId('trainer-app-host')
    const root = host.shadowRoot
    expect(root).not.toBeNull()
    expect(root!.querySelector('#root')).not.toBeNull()
    expect(root!.querySelector('#out')!.textContent).toBe('42')
    // css is inside the shadow root, so it cannot leak into the page
    expect(root!.querySelector('style')!.textContent).toContain('#root{color:rgb(1,2,3)}')

    expect(calls.some((u) => u.includes('/trainer/analyze'))).toBe(true)
    expect(calls.some((u) => u.includes('/trainer/t1/answer'))).toBe(true)
    vi.unstubAllGlobals()
  })
})
