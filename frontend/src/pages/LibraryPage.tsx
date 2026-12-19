import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Discipline, Lecture } from '../lib/types'
import { Button, buttonClass } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonList } from '../components/ui/Skeleton'
import { Monogram, monogramLetter } from '../components/ui/Monogram'
import { useToast } from '../components/ui/Toast'
import { usePageTitle } from '../lib/useTheme'

type DeleteTarget = { kind: 'lecture'; item: Lecture } | { kind: 'discipline'; item: Discipline }

/** Secondary lecture actions collapse into a compact "⋯" menu on every screen size. */
function LectureMenu({ lecture }: { lecture: Lecture }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Close on outside click and Escape, like a native menu.
  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const item = 'rounded-lg px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800'

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`Другие действия: ${lecture.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="grid h-8 w-8 place-items-center rounded-lg border border-neutral-200 text-neutral-600 transition-colors hover:border-brand-primary hover:text-brand-primary dark:border-neutral-700 dark:text-neutral-300"
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div role="menu" aria-label={`Действия: ${lecture.title}`} className="absolute right-0 z-20 mt-1 flex w-52 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white p-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          <Link role="menuitem" to={`/lectures/${lecture.id}/scan`} onClick={() => setOpen(false)} className={item}>Сканировать доску</Link>
          <Link role="menuitem" to={`/lectures/${lecture.id}/trainers`} onClick={() => setOpen(false)} className={item}>Сохранённые тренажёры</Link>
          <Link role="menuitem" to={`/trainer/${lecture.id}`} onClick={() => setOpen(false)} className={item}>Тренажёр из фото</Link>
        </div>
      )}
    </div>
  )
}

export function LibraryPage() {
  const [disciplines, setDisciplines] = useState<Discipline[]>([])
  const [lectures, setLectures] = useState<Record<string, Lecture[]>>({})
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [lectureDiscipline, setLectureDiscipline] = useState<string | null>(null)
  const [lectureTitle, setLectureTitle] = useState('')
  const [creatingLecture, setCreatingLecture] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [query, setQuery] = useState('')
  const toast = useToast()
  usePageTitle('Учебная библиотека')

  async function refresh() {
    try {
      const ds = await api.listDisciplines()
      setDisciplines(ds)
      const map: Record<string, Lecture[]> = {}
      for (const d of ds) {
        map[d.id] = await api.listLectures(d.id)
      }
      setLectures(map)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  async function addDiscipline(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    try {
      await api.createDiscipline(title.trim())
      setTitle('')
      await refresh()
      toast('Дисциплина добавлена', 'success')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function openLectureForm(d: Discipline) {
    setLectureDiscipline(d.id)
    setLectureTitle(`Лекция ${(lectures[d.id]?.length ?? 0) + 1}`)
    setError('')
  }

  async function addLecture(e: React.FormEvent, d: Discipline) {
    e.preventDefault()
    const name = lectureTitle.trim()
    if (!name || creatingLecture) return
    setCreatingLecture(true)
    try {
      await api.createLecture(d.id, name)
      setLectureDiscipline(null)
      await refresh()
      toast('Лекция создана', 'success')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCreatingLecture(false)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      if (deleteTarget.kind === 'discipline') {
        const { id } = deleteTarget.item
        await api.deleteDiscipline(id)
        setDisciplines((prev) => prev.filter((d) => d.id !== id))
        setLectures((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id)))
        if (lectureDiscipline === id) setLectureDiscipline(null)
      } else {
        const { id, discipline_id } = deleteTarget.item
        await api.deleteLecture(id)
        setLectures((prev) => ({ ...prev, [discipline_id]: (prev[discipline_id] ?? []).filter((lec) => lec.id !== id) }))
      }
      setDeleteTarget(null)
      setError('')
      toast('Удалено', 'success')
    } catch (e) { setError((e as Error).message) }
    finally { setDeleting(false) }
  }

  // Filter disciplines/lectures by the search query.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return disciplines.map((d) => ({ discipline: d, lectures: lectures[d.id] ?? [] }))
    return disciplines
      .map((d) => ({
        discipline: d,
        lectures: (lectures[d.id] ?? []).filter((lec) => lec.title.toLowerCase().includes(q)),
      }))
      .filter((row) => row.discipline.title.toLowerCase().includes(q) || row.lectures.length > 0)
  }, [disciplines, lectures, query])

  const totalLectures = useMemo(
    () => Object.values(lectures).reduce((sum, items) => sum + items.length, 0),
    [lectures],
  )

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10 animate-fade-up">
      <section className="hero-panel mb-8 rounded-card px-5 py-7 sm:px-10 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-xl">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand-border-light">Преподаватель пишет. Ты слушаешь.</p>
            <h1 className="mb-3 text-2xl leading-tight sm:text-[40px]">Учебная библиотека</h1>
            <p className="max-w-md text-base leading-relaxed text-neutral-200">Сохраняйте лекции с доски, создавайте конспекты и интерактивные модели по фотографии.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/trainer"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-primary px-5 py-3 text-sm font-medium text-white hover:bg-brand-primary-hover"
            >
              Тренажёр из фото <span aria-hidden="true">→</span>
            </Link>
            <a
              href="https://www.itbmstu.ru/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden rounded-xl border border-white/25 px-4 py-3 text-sm text-neutral-100 hover:bg-white/10 sm:inline-flex"
            >
              Кафедра ИУ-3
            </a>
          </div>
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="display-title text-xl sm:text-2xl">Мои дисциплины</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {disciplines.length} дисциплин · {totalLectures} лекций
          </p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по дисциплинам и лекциям…"
          aria-label="Поиск по дисциплинам и лекциям"
          className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand-primary dark:border-neutral-700 dark:bg-neutral-900"
        />
        <form onSubmit={addDiscipline} className="flex min-w-0 flex-[1.4] gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Новая дисциплина, например «Математический анализ»"
            aria-label="Название новой дисциплины"
            className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand-primary dark:border-neutral-700 dark:bg-neutral-900"
          />
          <Button type="submit" variant="primary">Добавить</Button>
        </form>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      {loading && <SkeletonList rows={3} />}

      {!loading && disciplines.length === 0 && (
        <EmptyState
          icon={<span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-primary text-xl font-display text-white">+</span>}
          title="Пока пусто"
          description="Создайте первую дисциплину в поле выше, добавьте лекцию и загрузите фото доски — конспект соберётся автоматически."
          action={(
            <a href="#new-discipline" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLInputElement>('input[aria-label="Название новой дисциплины"]')?.focus() }} className={buttonClass('primary', 'md')}>
              Создать первую дисциплину
            </a>
          )}
        />
      )}

      {!loading && disciplines.length > 0 && filtered.length === 0 && (
        <EmptyState title="Ничего не найдено" description="Попробуйте изменить поисковый запрос." />
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {filtered.map(({ discipline: d, lectures: items }) => (
          <section
            key={d.id}
            className="relative overflow-hidden rounded-card border border-brand-border-light bg-white p-5 transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 sm:p-6"
          >
            {/* Brand accent strip, кафедра ИУ-3 */}
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-brand-primary" />
            <div className="flex items-start gap-3 pl-2">
              <Monogram letter={monogramLetter(d.title)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="min-w-0 truncate text-lg font-semibold">{d.title}</h2>
                  <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-brand-primary dark:bg-indigo-950 dark:text-brand-border-light">
                    {items.length} {items.length === 1 ? 'лекция' : items.length >= 2 && items.length <= 4 ? 'лекции' : 'лекций'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-neutral-500">Дисциплина · кафедра ИУ-3</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onClick={() => openLectureForm(d)} disabled={creatingLecture}>
                    + лекция
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={creatingLecture}
                    onClick={() => { setError(''); setDeleteTarget({ kind: 'discipline', item: d }) }}
                    aria-label={`Удалить дисциплину ${d.title}`}
                  >
                    Удалить
                  </Button>
                </div>
              </div>
            </div>

            {lectureDiscipline === d.id && (
              <form onSubmit={(e) => addLecture(e, d)} className="mt-4 flex flex-wrap items-center gap-2 pl-2">
                <input
                  aria-label="Название лекции"
                  value={lectureTitle}
                  onChange={(e) => setLectureTitle(e.target.value)}
                  autoFocus
                  disabled={creatingLecture}
                  className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-primary dark:border-neutral-700 dark:bg-neutral-900"
                />
                <Button type="submit" variant="primary" size="sm" disabled={creatingLecture || !lectureTitle.trim()}>
                  {creatingLecture ? 'Создаём…' : 'Создать'}
                </Button>
                <Button variant="ghost" size="sm" disabled={creatingLecture} onClick={() => setLectureDiscipline(null)}>
                  Отмена
                </Button>
              </form>
            )}

            <ul className="mt-4 divide-y divide-neutral-100 pl-2 dark:divide-neutral-800">
              {items.map((lec) => (
                <li key={lec.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/lectures/${lec.id}`}
                      className="block truncate text-sm font-semibold hover:text-brand-primary dark:hover:text-indigo-300"
                    >
                      {lec.title}
                    </Link>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      Листов: {lec.page_count} · {lec.paper_style === 'grid' ? 'клетка' : lec.paper_style === 'blank' ? 'белая' : 'линейка'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Link to={`/lectures/${lec.id}`} className={buttonClass('primary', 'sm')}>Открыть</Link>
                    <LectureMenu lecture={lec} />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setError(''); setDeleteTarget({ kind: 'lecture', item: lec }) }}
                      aria-label={`Удалить лекцию ${lec.title}`}
                      className="!px-2 text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
                    >
                      ✕
                    </Button>
                  </div>
                </li>
              ))}
              {items.length === 0 && (
                <li className="py-3 text-xs text-neutral-400">Лекций пока нет — нажмите «+ лекция».</li>
              )}
            </ul>
          </section>
        ))}
      </div>

      <Modal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'discipline' ? 'Удалить дисциплину?' : 'Удалить лекцию?'}
        onClose={() => { if (!deleting) setDeleteTarget(null) }}
        footer={
          <>
            <Button variant="secondary" autoFocus disabled={deleting} onClick={() => setDeleteTarget(null)}>Отмена</Button>
            <Button variant="danger" disabled={deleting} onClick={confirmDelete}>
              {deleting ? 'Удаляю…' : deleteTarget?.kind === 'discipline' ? 'Удалить дисциплину' : 'Удалить лекцию'}
            </Button>
          </>
        }
      >
        {deleteTarget?.kind === 'discipline'
          ? `«${deleteTarget.item.title}» и все её лекции и конспекты будут удалены из библиотеки.`
          : deleteTarget && `«${deleteTarget.item.title}» и её конспект будут удалены из библиотеки.`}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </Modal>
    </div>
  )
}
