import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

type Tone = 'info' | 'success' | 'error'
type Toast = { id: number; text: string; tone: Tone }

const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {})

export function useToast() {
  return useContext(ToastContext)
}

const TONE_CLASS: Record<Tone, string> = {
  info: 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900',
  success: 'bg-emerald-600 text-white',
  error: 'bg-red-600 text-white',
}

let nextId = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const push = useCallback((text: string, tone: Tone = 'info') => {
    const id = ++nextId
    setToasts((items) => [...items, { id, text, tone }])
    window.setTimeout(() => setToasts((items) => items.filter((t) => t.id !== id)), 4000)
  }, [])

  const value = useMemo(() => push, [push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} role="status" className={`pointer-events-auto animate-fade-up rounded-xl px-4 py-2 text-sm shadow-lg ${TONE_CLASS[toast.tone]}`}>
            {toast.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
