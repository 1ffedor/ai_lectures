import { BrowserRouter, Link, NavLink, Route, Routes, useSearchParams } from 'react-router-dom'
import { LibraryPage } from './pages/LibraryPage'
import { ScanPage } from './pages/ScanPage'
import { NotebookPage } from './pages/NotebookPage'
import { SchedulePage } from './pages/SchedulePage'
import { TrainerPage } from './pages/TrainerPage'
import { SavedTrainersPage } from './pages/SavedTrainersPage'
import { PresentationPage } from './pages/PresentationPage'
import { ToastProvider } from './components/ui/Toast'
import { useTheme } from './lib/useTheme'

export const DEPARTMENT_URL = 'https://www.itbmstu.ru/'

function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      onClick={toggle}
      title={dark ? 'Светлая тема' : 'Тёмная тема'}
      aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-neutral-700 text-sm text-white hover:bg-neutral-800 sm:h-10 sm:w-10"
    >
      {dark ? '☀️' : '🌙'}
    </button>
  )
}

function SiteHeader() {
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-lg px-2.5 py-2 text-xs transition-colors sm:px-3 sm:text-sm ${isActive ? 'bg-brand-primary text-white' : 'text-neutral-100 hover:bg-neutral-800'}`
  return (
    <header className="app-header flex items-center">
      <div className="safe-x mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:flex-nowrap sm:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="BoardSync AI">
          <img src="/iu3-logo.webp" alt="" width={28} height={28} className="h-7 w-7" aria-hidden="true" />
          <span className="display-title whitespace-nowrap text-lg tracking-tight text-white sm:text-2xl">Board Sync AI</span>
        </Link>
        <nav className="app-header-nav order-3 flex w-full gap-1 sm:order-none sm:w-auto" aria-label="Основное меню">
          <NavLink end to="/" className={navClass}>Библиотека</NavLink>
          <NavLink to="/schedule" className={navClass}>Расписание</NavLink>
          <NavLink to="/trainer" className={navClass}>Тренажёр</NavLink>
          <NavLink to="/trainers" className={navClass}>Мои тренажёры</NavLink>
          <NavLink to="/presentation" className={navClass}>Презентация</NavLink>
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
            className="grid h-11 w-11 place-items-center rounded-full border border-neutral-700 text-xs text-white hover:bg-neutral-800 sm:hidden"
          >
            ИУ-3
          </a>
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

/** When `?embed=1` is set, the app is rendered inside an iframe of the
 * presentation deck: the site header is hidden so the embedded screen fits
 * the deck's frame without a second scrollbar. */
function Shell() {
  const [params] = useSearchParams()
  const embed = params.get('embed') === '1'
  return (
    <>
      {!embed && <SiteHeader />}
      <Routes>
        <Route path="/" element={<LibraryPage />} />
        <Route path="/schedule" element={<SchedulePage />} />
        <Route path="/lectures/:lectureId/scan" element={<ScanPage />} />
        <Route path="/lectures/:lectureId/notebook" element={<NotebookPage />} />
        <Route path="/trainer" element={<TrainerPage />} />
        <Route path="/trainer/:lectureId" element={<TrainerPage />} />
        <Route path="/trainers" element={<SavedTrainersPage />} />
        <Route path="/lectures/:lectureId/trainers" element={<SavedTrainersPage />} />
        <Route path="/lectures/:lectureId" element={<NotebookPage />} />
        <Route path="/presentation" element={<PresentationPage />} />
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </ToastProvider>
  )
}
