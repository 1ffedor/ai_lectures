import { useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { LibraryPage } from './pages/LibraryPage'
import { ScanPage } from './pages/ScanPage'
import { NotebookPage } from './pages/NotebookPage'
import { TrainerPage } from './pages/TrainerPage'
import { SavedTrainersPage } from './pages/SavedTrainersPage'

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  return (
    <button
      onClick={() => setDark((d) => !d)}
      title="Тема"
      aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-neutral-700 text-sm text-white hover:bg-neutral-800"
    >
      {dark ? '☀️' : '🌙'}
    </button>
  )
}

function SiteHeader() {
  const navClass = ({ isActive }: { isActive: boolean }) => `rounded-lg px-2 py-2 text-xs transition-colors sm:px-3 sm:text-sm ${isActive ? 'bg-indigo-600 text-white' : 'text-neutral-100 hover:bg-neutral-800'}`
  return (
    <header className="app-header flex items-center">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:flex-nowrap sm:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-3" aria-label="BoardSync AI">
          <span className="display-title text-xl tracking-tight text-white sm:text-2xl">Board Sync AI</span>
        </Link>
        <nav className="order-3 flex w-full gap-1 sm:order-none sm:w-auto" aria-label="Основное меню">
          <NavLink end to="/" className={navClass}>Библиотека</NavLink>
          <NavLink to="/trainer" className={navClass}>Тренажёр</NavLink>
          <NavLink to="/trainers" className={navClass}>Мои тренажёры</NavLink>
        </nav>
        <ThemeToggle />
      </div>
    </header>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <SiteHeader />
      <Routes>
        <Route path="/" element={<LibraryPage />} />
        <Route path="/lectures/:lectureId/scan" element={<ScanPage />} />
        <Route path="/lectures/:lectureId/notebook" element={<NotebookPage />} />
        <Route path="/trainer" element={<TrainerPage />} />
        <Route path="/trainer/:lectureId" element={<TrainerPage />} />
        <Route path="/trainers" element={<SavedTrainersPage />} />
        <Route path="/lectures/:lectureId/trainers" element={<SavedTrainersPage />} />
        <Route path="/lectures/:lectureId" element={<NotebookPage />} />
      </Routes>
    </BrowserRouter>
  )
}
