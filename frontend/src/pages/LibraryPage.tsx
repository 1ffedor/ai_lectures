import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Discipline, Lecture } from '../lib/types'
import { Button, buttonClass } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonList } from '../components/ui/Skeleton'
import { useToast } from '../components/ui/Toast'
import { usePageTitle } from '../lib/useTheme'

type DeleteTarget = { kind: 'lecture'; item: Lecture } | { kind: 'discipline'; item: Discipline }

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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10 animate-fade-up">
      <section className="hero-panel mb-8 rounded-card px-6 py-8 sm:px-10 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-xl">
            <h1 className="mb-3 text-3xl leading-tight sm:text-[40px]">Учебная библиотека</h1>
            <p className="max-w-md text-base leading-relaxed text-neutral-200">Сохраняйте лекции с доски, создавайте конспекты и интерактивные модели по фотографии.</p>
          </div>
          <Link
            to="/trainer"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Тренажёр из фото <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 className="display-title text-xl sm:text-2xl">Мои дисциплины</h2>
        <span className="text-sm text-neutral-500">{disciplines.length} всего</span>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по дисциплинам и лекциям…"
          aria-label="Поиск по дисциплинам и лекциям"
          className="min-w-[200px] flex-1 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
      </div>

      <form onSubmit={addDiscipline} className="mb-6 flex gap-2 rounded-card border border-brand-border-light bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Новая дисциплина, например «Математический анализ»"
          className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-950"
        />
        <Button type="submit" variant="primary">Добавить</Button>
      </form>

      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      {loading && <SkeletonList rows={3} />}

      {!loading && disciplines.length === 0 && (
        <EmptyState
          title="Пока пусто"
          description="Создайте первую дисциплину, добавьте лекцию и загрузите фото доски — конспект соберётся автоматически."
        />
      )}

      {!loading && disciplines.length > 0 && filtered.length === 0 && (
        <EmptyState title="Ничего не найдено" description="Попробуйте изменить поисковый запрос." />
      )}

      <div className="space-y-4">
        {filtered.map(({ discipline: d, lectures: items }) => (
          <section
            key={d.id}
            className="rounded-card border border-brand-border-light bg-white p-5 transition-shadow hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900 sm:p-6"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{d.title}</h2>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openLectureForm(d)}
                  disabled={creatingLecture}
                >
                  + лекция
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={creatingLecture}
                  onClick={() => { setError(''); setDeleteTarget({ kind: 'discipline', item: d }) }}
                  aria-label={`Удалить дисциплину ${d.title}`}
                >
                  Удалить дисциплину
                </Button>
              </div>
            </div>
            {lectureDiscipline === d.id && (
              <form onSubmit={(e) => addLecture(e, d)} className="mb-3 flex flex-wrap items-center gap-2">
                <input
                  aria-label="Название лекции"
                  value={lectureTitle}
                  onChange={(e) => setLectureTitle(e.target.value)}
                  autoFocus
                  disabled={creatingLecture}
                  className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-900"
                />
                <Button type="submit" variant="primary" size="sm" disabled={creatingLecture || !lectureTitle.trim()}>
                  {creatingLecture ? 'Создаём…' : 'Создать'}
                </Button>
                <Button variant="ghost" size="sm" disabled={creatingLecture} onClick={() => setLectureDiscipline(null)}>
                  Отмена
                </Button>
              </form>
            )}
            <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {items.map((lec) => (
                <li key={lec.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link
                    to={`/lectures/${lec.id}`}
                    className="text-sm font-medium hover:text-indigo-600 dark:hover:text-indigo-300"
                  >
                    {lec.title}
                  </Link>
                  <div className="flex flex-wrap gap-1.5">
                    <Link to={`/lectures/${lec.id}/scan`} className={buttonClass('secondary', 'sm')}>Сканировать</Link>
                    <Link to={`/lectures/${lec.id}/notebook`} className={buttonClass('secondary', 'sm')}>Тетрадь</Link>
                    <Link to={`/trainer/${lec.id}`} className={buttonClass('secondary', 'sm')}>Тренажёр</Link>
                    <Link to={`/lectures/${lec.id}/trainers`} className={buttonClass('ghost', 'sm')}>Сохранённые</Link>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => { setError(''); setDeleteTarget({ kind: 'lecture', item: lec }) }}
                      aria-label={`Удалить лекцию ${lec.title}`}
                    >
                      Удалить
                    </Button>
                  </div>
                </li>
              ))}
              {items.length === 0 && (
                <li className="py-2 text-xs text-neutral-400">Лекций пока нет</li>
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
