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
        {trainers.map((trainer) => (
          <article key={trainer.trainer_id} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
            {trainer.image_available && <img src={trainerImageUrl(trainer.trainer_id)} alt="Исходное фото лекции" loading="lazy" className="h-36 w-full bg-neutral-100 object-cover" />}
            <div className="space-y-3 p-4">
              <p className="text-xs text-neutral-500">{new Date(trainer.created_at).toLocaleDateString('ru-RU')}</p>
              <h2 className="text-lg font-semibold">{trainer.title}</h2>
              <div className="flex flex-wrap gap-2">
                <Link to={`${trainer.lecture_id ? `/trainer/${trainer.lecture_id}` : '/trainer'}?simulation=${trainer.trainer_id}`} className={buttonClass('primary', 'md')}>Открыть тренажёр →</Link>
                <Button variant="danger" size="md" onClick={() => { setError(''); setDeleteTarget(trainer) }} aria-label={`Удалить тренажёр ${trainer.title}`}>Удалить</Button>
              </div>
            </div>
          </article>
        ))}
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
