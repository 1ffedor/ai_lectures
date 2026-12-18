import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, trainerImageUrl } from '../lib/api'
import type { SavedTrainer } from '../lib/types'

export function SavedTrainersPage() {
  const { lectureId } = useParams<{ lectureId?: string }>()
  const [trainers, setTrainers] = useState<SavedTrainer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SavedTrainer | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api.listSavedTrainers(lectureId).then((result) => {
      if (active) setTrainers(result)
    }).catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [lectureId])

  async function confirmDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await api.deleteTrainer(deleteTarget.trainer_id)
      setTrainers((items) => items.filter((item) => item.trainer_id !== deleteTarget.trainer_id))
      setDeleteTarget(null)
      setError('')
    } catch (e) { setError((e as Error).message) }
    finally { setDeleting(false) }
  }

  const createPath = lectureId ? `/trainer/${lectureId}` : '/trainer'
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <Link to={lectureId ? `/lectures/${lectureId}/notebook` : '/'} className="text-sm text-indigo-600 hover:underline">← {lectureId ? 'Тетрадь' : 'Библиотека'}</Link>
      <header className="mb-6 mt-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl">{lectureId ? 'Тренажёры лекции' : 'Мои тренажёры'}</h1>
          <p className="mt-2 text-sm text-neutral-500">Сохранённые приложения открываются сразу, без повторной генерации.</p>
        </div>
        <Link to={createPath} className="rounded-xl bg-indigo-600 px-4 py-3 text-sm font-medium text-white hover:bg-indigo-500">+ Создать тренажёр</Link>
      </header>
      {loading && <p className="text-sm text-neutral-500">Загрузка…</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-600">{error}</p>}
      {!loading && !error && !trainers.length && <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-700 dark:bg-neutral-900">
        <p className="mb-4 text-neutral-500">Пока нет сохранённых тренажёров.</p>
        <Link to={createPath} className="text-sm font-medium text-indigo-600">Создать из фотографии →</Link>
      </div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {trainers.map((trainer) => (
          <article key={trainer.trainer_id} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
            {trainer.image_available && <img src={trainerImageUrl(trainer.trainer_id)} alt="Исходное фото лекции" loading="lazy" className="h-36 w-full bg-neutral-100 object-cover" />}
            <div className="space-y-3 p-4">
              <p className="text-xs text-neutral-500">{new Date(trainer.created_at).toLocaleDateString('ru-RU')}</p>
              <h2 className="text-lg font-semibold">{trainer.title}</h2>
              <div className="flex flex-wrap gap-2">
                <Link to={`${trainer.lecture_id ? `/trainer/${trainer.lecture_id}` : '/trainer'}?simulation=${trainer.trainer_id}`} className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Открыть тренажёр →</Link>
                <button onClick={() => { setError(''); setDeleteTarget(trainer) }} aria-label={`Удалить тренажёр ${trainer.title}`} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-300">Удалить</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {deleteTarget && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <section role="dialog" aria-modal="true" aria-labelledby="delete-trainer-title" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-neutral-900">
          <h2 id="delete-trainer-title" className="mb-2 text-lg font-semibold">Удалить тренажёр?</h2>
          <p className="mb-5 text-sm text-neutral-500">«{deleteTarget.title}» будет удалён из сохранённых тренажёров.</p>
          {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button autoFocus disabled={deleting} onClick={() => setDeleteTarget(null)} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm">Отмена</button>
            <button disabled={deleting} onClick={confirmDelete} className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50">{deleting ? 'Удаляю…' : 'Удалить тренажёр'}</button>
          </div>
        </section>
      </div>}
    </div>
  )
}
