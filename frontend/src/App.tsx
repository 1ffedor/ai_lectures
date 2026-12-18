import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { LibraryPage } from './pages/LibraryPage'
import { ScanPage } from './pages/ScanPage'
import { NotebookPage } from './pages/NotebookPage'
import { TrainerPage } from './pages/TrainerPage'
import { SavedTrainersPage } from './pages/SavedTrainersPage'
import { ToastProvider } from './components/ui/Toast'
import { useTheme } from './lib/useTheme'

export const DEPARTMENT_URL = 'https://www.itbmstu.ru/'
export const DEPARTMENT_VK = 'https://vk.com/iu3bmstu'

function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      onClick={toggle}
      title={dark ? 'Светлая тема' : 'Тёмная тема'}
      aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-700 text-sm text-white hover:bg-neutral-800"
    >
      {dark ? '☀️' : '🌙'}
    </button>
  )
}

function SiteHeader() {
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-2 py-2 text-xs transition-colors sm:px-3 sm:text-sm ${isActive ? 'bg-indigo-600 text-white' : 'text-neutral-100 hover:bg-neutral-800'}`
  return (
    <header className="app-header flex items-center">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:flex-nowrap sm:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="BoardSync AI">
          <img src="/iu3-logo.webp" alt="" width={28} height={28} className="h-7 w-7" aria-hidden="true" />
          <span className="display-title text-xl tracking-tight text-white sm:text-2xl">Board Sync AI</span>
        </Link>
        <nav className="order-3 flex w-full gap-1 sm:order-none sm:w-auto" aria-label="Основное меню">
          <NavLink end to="/" className={navClass}>Библиотека</NavLink>
          <NavLink to="/trainer" className={navClass}>Тренажёр</NavLink>
          <NavLink to="/trainers" className={navClass}>Мои тренажёры</NavLink>
        </nav>
        <div className="flex items-center gap-2">
          <a
            href={DEPARTMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden rounded-lg px-2 py-2 text-xs text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-white sm:inline-block sm:text-sm"
          >
            Сайт кафедры
          </a>
          <a
            href={DEPARTMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Сайт кафедры ИУ-3 (откроется в новой вкладке)"
            className="grid h-10 w-10 place-items-center rounded-full border border-neutral-700 text-xs text-white hover:bg-neutral-800 sm:hidden"
          >
            ИУ-3
          </a>
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

function SiteFooter() {
  return (
    <footer className="border-t border-neutral-200 bg-white py-8 text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-8">
        <div>
          <p className="font-medium text-neutral-800 dark:text-neutral-100">BoardSync AI</p>
          <p className="mt-1 text-xs">Преподаватель пишет. Ты слушаешь.</p>
        </div>
        <div className="flex flex-col gap-1.5 text-xs">
          <p className="font-medium text-neutral-700 dark:text-neutral-200">Кафедра ИУ-3 «Информационные системы и телекоммуникации»</p>
          <a className="hover:text-indigo-600" href={DEPARTMENT_URL} target="_blank" rel="noopener noreferrer">itbmstu.ru</a>
          <a className="hover:text-indigo-600" href={DEPARTMENT_VK} target="_blank" rel="noopener noreferrer">VK · vk.com/iu3bmstu</a>
          <a className="hover:text-indigo-600" href="mailto:iu3@bmstu.ru">iu3@bmstu.ru</a>
          <a className="hover:text-indigo-600" href="tel:+74992636286">+7 (499) 263-62-86</a>
        </div>
      </div>
    </footer>
  )
}

export default function App() {
  return (
    <ToastProvider>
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
        <SiteFooter />
      </BrowserRouter>
    </ToastProvider>
  )
}
