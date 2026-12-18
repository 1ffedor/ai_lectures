import { useEffect, useState } from 'react'

const STORAGE_KEY = 'boardsync-theme'

export type Theme = 'light' | 'dark'

function preferredTheme(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
  return prefersDark ? 'dark' : 'light'
}

/** Theme persisted in localStorage, falling back to the system preference. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(preferredTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem(STORAGE_KEY, theme)
  }, [theme])

  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  return { theme, toggle }
}

/** Sets document.title for the current screen (restores it on unmount). */
export function usePageTitle(title?: string) {
  useEffect(() => {
    if (!title) return
    const previous = document.title
    document.title = `${title} · BoardSync AI`
    return () => {
      document.title = previous
    }
  }, [title])
}
