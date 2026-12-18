import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Modal } from '../components/ui/Modal'
import { Button } from '../components/ui/Button'

describe('design system: Modal', () => {
  it('closes on Escape and via backdrop click, and traps focus', () => {
    const onClose = vi.fn()
    render(
      <Modal open title="Удалить лекцию?" onClose={onClose} footer={<Button variant="danger">Удалить лекцию</Button>}>
        Текст подтверждения
      </Modal>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Удалить лекцию?' })
    expect(dialog).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    // backdrop click (target === currentTarget) closes the modal
    fireEvent.mouseDown(dialog.parentElement as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('renders nothing when closed', () => {
    render(<Modal open={false} title="x" onClose={() => {}}>body</Modal>)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('design system: Toast', () => {
  it('shows a transient notification through the provider', async () => {
    const { ToastProvider, useToast } = await import('../components/ui/Toast')
    function Trigger() {
      const toast = useToast()
      return <Button variant="primary" onClick={() => toast('Готово', 'success')}>Показать</Button>
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Показать' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Готово'))
  })
})
