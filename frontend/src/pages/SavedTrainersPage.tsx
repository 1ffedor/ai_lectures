import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, trainerImageUrl } from '../lib/api'
import type { SavedTrainer } from '../lib/types'
import { Button, buttonClass } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonList } from '../components/ui/Skeleton'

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

  // Auto-refresh while any trainer is still generating in the background.
  const hasGenerating = trainers.some((t) => t.status === 'generating')
  useEffect(() => {
    if (!hasGenerating) return
    let active = true
    const timer = window.setInterval(() => {
      api.listSavedTrainers(lectureId).then((result) => { if (active) setTrainers(result) }).catch(() => {})
    }, 2000)
    return () => { active = false; window.clearInterval(timer) }
  }, [hasGenerating, lectureId])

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
      <Link to={lectureId ? `/lectures/${lectureId}/notebook` : '/'} className="text-sm text-brand-primary hover:underline">← {lectureId ? 'Тетрадь' : 'Библиотека'}</Link>
      <header className="mb-6 mt-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl">{lectureId ? 'Тренажёры лекции' : 'Мои тренажёры'}</h1>
          <p className="mt-2 text-sm text-neutral-500">Сохранённые приложения открываются сразу, без повторной генерации.</p>
        </div>
        <Link to={createPath} className="rounded-xl bg-brand-primary px-4 py-3 text-sm font-medium text-white hover:bg-brand-primary-hover">+ Создать тренажёр</Link>
      </header>
      {loading && <SkeletonList rows={3} />}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-600">{error}</p>}
      {!loading && !error && !trainers.length && (
        <EmptyState
          title="Пока нет сохранённых тренажёров"
          description="Создайте тренажёр из фотографии доски — он появится здесь."
          action={<Link to={createPath} className={buttonClass('primary', 'md')}>Создать из фотографии →</Link>}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {trainers.map((trainer) => {
          const status = trainer.status ?? 'ready'
          const generating = status === 'generating'
          const failed = status === 'error'
          return (
            <article key={trainer.trainer_id} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
              {trainer.image_available && <img src={trainerImageUrl(trainer.trainer_id)} alt="Исходное фото лекции" loading="lazy" className="h-36 w-full bg-neutral-100 object-cover" />}
              <div className="space-y-3 p-4">
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <span>{new Date(trainer.created_at).toLocaleDateString('ru-RU')}</span>
                  {generating && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2 py-0.5 text-brand-primary-hover dark:bg-indigo-950 dark:text-indigo-300">
                      <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-brand-primary" aria-hidden="true" />
                      генерируется…
                    </span>
                  )}
                  {failed && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-600 dark:bg-red-950/40 dark:text-red-300">ошибка</span>
                  )}
                </div>
                <h2 className="text-lg font-semibold">{trainer.title}</h2>
                <div className="flex flex-wrap gap-2">
                  {generating ? (
                    <button
                      type="button"
                      disabled
                      className={buttonClass('secondary', 'md')}
                      aria-label={`Тренажёр ${trainer.title} генерируется`}
                    >
                      Генерируется…
                    </button>
                  ) : failed ? (
                    <Link to={`${trainer.lecture_id ? `/trainer/${trainer.lecture_id}` : '/trainer'}`} className={buttonClass('primary', 'md')}>Попробовать снова →</Link>
                  ) : (
                    <Link to={`${trainer.lecture_id ? `/trainer/${trainer.lecture_id}` : '/trainer'}?simulation=${trainer.trainer_id}`} className={buttonClass('primary', 'md')}>Открыть тренажёр →</Link>
                  )}
                  <Button variant="danger" size="md" onClick={() => { setError(''); setDeleteTarget(trainer) }} aria-label={`Удалить тренажёр ${trainer.title}`}>Удалить</Button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
      <Modal
        open={Boolean(deleteTarget)}
        title="Удалить тренажёр?"
        onClose={() => { if (!deleting) setDeleteTarget(null) }}
        footer={
          <>
            <Button variant="secondary" autoFocus disabled={deleting} onClick={() => setDeleteTarget(null)}>Отмена</Button>
            <Button variant="danger" disabled={deleting} onClick={confirmDelete}>{deleting ? 'Удаляю…' : 'Удалить тренажёр'}</Button>
          </>
        }
      >
        {deleteTarget && `«${deleteTarget.title}» будет удалён из сохранённых тренажёров.`}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </Modal>
    </div>
  )
}
