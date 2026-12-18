import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { LibraryPage } from './pages/LibraryPage'
import { ScanPage } from './pages/ScanPage'
import { NotebookPage } from './pages/NotebookPage'
import { TrainerPage } from './pages/TrainerPage'

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  return (
    <button
      onClick={() => setDark((d) => !d)}
      title="Тема"
      className="fixed right-4 top-4 z-50 rounded-full border border-neutral-200 bg-white/80 px-2.5 py-1 text-xs shadow-sm backdrop-blur hover:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900/80"
    >
      {dark ? '☀️' : '🌙'}
    </button>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeToggle />
      <Routes>
        <Route path="/" element={<LibraryPage />} />
        <Route path="/lectures/:lectureId/scan" element={<ScanPage />} />
        <Route path="/lectures/:lectureId/notebook" element={<NotebookPage />} />
        <Route path="/trainer" element={<TrainerPage />} />
        <Route path="/trainer/:lectureId" element={<TrainerPage />} />
        <Route path="/lectures/:lectureId" element={<NotebookPage />} />
      </Routes>
    </BrowserRouter>
  )
}
