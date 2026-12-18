import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Discipline, Lecture } from '../lib/types'

export function LibraryPage() {
  const [disciplines, setDisciplines] = useState<Discipline[]>([])
  const [lectures, setLectures] = useState<Record<string, Lecture[]>>({})
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [lectureDiscipline, setLectureDiscipline] = useState<string | null>(null)
  const [lectureTitle, setLectureTitle] = useState('')
  const [creatingLecture, setCreatingLecture] = useState(false)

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
    await api.createDiscipline(title.trim())
    setTitle('')
    refresh()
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
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCreatingLecture(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10 animate-fade-up">
      <section className="hero-panel mb-8 rounded-[24px] px-6 py-9 sm:px-10 sm:py-12">
        <div className="max-w-xl">
          <h1 className="mb-4 text-3xl leading-tight sm:text-[44px]">Учебная библиотека</h1>
          <p className="mb-7 max-w-md text-base leading-relaxed text-neutral-200">Сохраняйте лекции с доски, создавайте конспекты и интерактивные модели по фотографии.</p>
        <Link
          to="/trainer"
          className="inline-flex items-center gap-3 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Тренажёр из фото <span aria-hidden="true">→</span>
        </Link>
        </div>
      </section>

      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 className="display-title text-xl sm:text-2xl">Мои дисциплины</h2>
        <span className="text-sm text-neutral-500">{disciplines.length} всего</span>
      </div>
      <form onSubmit={addDiscipline} className="mb-6 flex gap-2 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Новая дисциплина, например «Математический анализ»"
          className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-950"
        />
        <button className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500">
          Добавить
        </button>
      </form>

      {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
      {loading && <p className="text-sm text-neutral-500">Загрузка…</p>}

      <div className="space-y-4">
        {disciplines.map((d) => (
          <section
            key={d.id}
            className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 sm:p-6"
          >
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{d.title}</h2>
              <button
                type="button"
                onClick={() => openLectureForm(d)}
                disabled={creatingLecture}
                className="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-neutral-800"
              >
                + лекция
              </button>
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
                <button type="submit" disabled={creatingLecture || !lectureTitle.trim()} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50">
                  {creatingLecture ? 'Создаём…' : 'Создать'}
                </button>
                <button type="button" disabled={creatingLecture} onClick={() => setLectureDiscipline(null)} className="rounded-xl px-3 py-2 text-sm text-neutral-500">
                  Отмена
                </button>
              </form>
            )}
            <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {(lectures[d.id] ?? []).map((lec) => (
                <li key={lec.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link
                    to={`/lectures/${lec.id}`}
                    className="text-sm font-medium hover:text-indigo-600 dark:hover:text-indigo-300"
                  >
                    {lec.title}
                  </Link>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/lectures/${lec.id}/scan`}
                      className="rounded-lg border border-neutral-200 px-2 py-1 text-xs hover:border-indigo-400 dark:border-neutral-700"
                    >
                      Сканировать
                    </Link>
                    <Link
                      to={`/lectures/${lec.id}/notebook`}
                      className="rounded-lg border border-neutral-200 px-2 py-1 text-xs hover:border-indigo-400 dark:border-neutral-700"
                    >
                      Тетрадь
                    </Link>
                    <Link
                      to={`/trainer/${lec.id}`}
                      className="rounded-lg border border-neutral-200 px-2 py-1 text-xs hover:border-indigo-400 dark:border-neutral-700"
                    >
                      Тренажёр
                    </Link>
                  </div>
                </li>
              ))}
              {(lectures[d.id] ?? []).length === 0 && (
                <li className="py-2 text-xs text-neutral-400">Лекций пока нет</li>
              )}
            </ul>
          </section>
        ))}
        {!loading && disciplines.length === 0 && (
          <p className="text-sm text-neutral-500">Пока пусто — создай первую дисциплину.</p>
        )}
      </div>
    </div>
  )
}
