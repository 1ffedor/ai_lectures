import { describe, expect, it, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PresentationPage } from '../pages/PresentationPage'

function renderDeck() {
  return render(
    <MemoryRouter initialEntries={['/presentation']}>
      <Routes>
        <Route path="/presentation" element={<PresentationPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PresentationPage', () => {
  beforeEach(() => {
    localStorage.clear()
    window.location.hash = ''
  })

  it('renders the cover slide with the brand and total slide count', () => {
    renderDeck()
    expect(screen.getByRole('application', { name: 'Презентация BoardSync AI' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /BoardSync\s*AI/ })).toBeInTheDocument()
    // The counter shows "01 / N" — derive N from the marks nav.
    const counter = document.querySelector('.pres-counter')
    expect(counter?.textContent).toMatch(/^01 \/ \d{2}$/)
    const total = Number(counter?.textContent?.split('/')[1].trim())
    expect(total).toBeGreaterThanOrEqual(8)
  })

  it('navigates with the next/prev buttons and keeps the counter in sync', () => {
    renderDeck()
    fireEvent.click(screen.getByRole('button', { name: 'Следующий слайд' }))
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^02 \//)
    fireEvent.click(screen.getByRole('button', { name: 'Предыдущий слайд' }))
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^01 \//)
  })

  it('navigates by keyboard (ArrowRight / ArrowLeft) and ignores arrows inside inputs', () => {
    renderDeck()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^02 \//)

    // An input inside the team slide must keep its own arrow behaviour.
    const nameInput = screen.getByLabelText('Имя участника 1')
    fireEvent.keyDown(nameInput, { key: 'ArrowRight' })
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^02 \//)

    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^01 \//)
  })

  it('opens the slide list dialog and jumps to a chosen slide', () => {
    renderDeck()
    fireEvent.click(screen.getByRole('button', { name: 'Список слайдов' }))
    const dialog = screen.getByRole('dialog', { name: 'Слайды' })
    const items = within(dialog).getAllByRole('button').filter((b) => /^\d{2}/.test(b.textContent ?? ''))
    expect(items.length).toBeGreaterThanOrEqual(8)

    fireEvent.click(items[2])
    expect(screen.queryByRole('dialog', { name: 'Слайды' })).not.toBeInTheDocument()
    expect(document.querySelector('.pres-counter')?.textContent).toMatch(/^03 \//)
  })

  it('edits team members on the team slide and remembers them in localStorage', () => {
    renderDeck()
    fireEvent.click(screen.getByRole('button', { name: 'Следующий слайд' }))
    const nameInput = screen.getByLabelText('Имя участника 1')
    fireEvent.change(nameInput, { target: { value: 'Иван Петров' } })
    fireEvent.change(screen.getByLabelText('Роль участника 1'), { target: { value: 'Бэкенд' } })
    expect(JSON.parse(localStorage.getItem('boardsync-presentation-team') ?? '[]')[0]).toEqual({ name: 'Иван Петров', role: 'Бэкенд' })
    // Initials appear on the portrait after a name is typed.
    expect(screen.getByText('ИП')).toBeInTheDocument()
  })

  it('starts the live app screen in a same-origin iframe on the demo slide', () => {
    renderDeck()
    fireEvent.keyDown(window, { key: 'End' })
    // navigate back to the demo slide via its mark
    fireEvent.click(screen.getByRole('button', { name: /Демонстрация/ }))
    expect(screen.queryByTitle('BoardSync AI — Библиотека')).not.toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Запустить экран' })[0])
    const frame = screen.getByTitle('BoardSync AI — Библиотека')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame).toHaveAttribute('src', '/?embed=1')

    // Switching tabs swaps the embedded route.
    fireEvent.click(screen.getByRole('tab', { name: 'Тренажёр' }))
    expect(screen.getByTitle('BoardSync AI — Тренажёр')).toHaveAttribute('src', '/trainer?embed=1')
  })
})
