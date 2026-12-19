import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, scanPreviewUrl } from '../lib/api'
import type { PlanItem, ScanPreviewResponse, SyncAction } from '../lib/types'
import { useClipboardImage } from '../lib/useClipboardImage'

const ACTION_LABEL: Record<string, string> = {
  add: 'Добавить',
  update: 'Дополнить',
  replace: 'Заменить',
  attach: 'Дописать рядом',
  keep: 'Оставить как есть',
}

const ACTION_HINT: Record<string, string> = {
  add: 'Новый материал, которого ещё нет в конспекте',
  update: 'Дополнение или исправление существующего блока',
  replace: 'Замена изменённого фрагмента без затрагивания остального',
  attach: 'Небольшое дополнение к соседнему блоку',
  keep: 'Блок уже есть в конспекте — дубликат не создаётся',
}

const ACTION_ORDER: SyncAction[] = ['add', 'update', 'replace', 'attach', 'keep']

export function ScanPage() {
  const { lectureId } = useParams<{ lectureId: string }>()
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [scan, setScan] = useState<ScanPreviewResponse | null>(null)
  const [plan, setPlan] = useState<PlanItem[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [processed, setProcessed] = useState(false)
  const [showProcessed, setShowProcessed] = useState(true)
  const [reviewed, setReviewed] = useState(false)

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  function acceptPhoto(f: File) {
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setScan(null)
    setPlan([])
    setProcessed(false)
    setError('')
    setReviewed(false)
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) acceptPhoto(f)
  }

  useClipboardImage(acceptPhoto, !loading)

  async function analyse() {
    if (!file || !lectureId) return
    setLoading(true)
    setError('')
    setReviewed(false)
    try {
      const res = await api.previewScan(lectureId, file)
      setScan(res)
      setPlan(res.plan)
      setProcessed(true)
      setShowProcessed(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function apply() {
    if (!scan || !lectureId) return
    setLoading(true)
    setError('')
    try {
      await api.applyPlan(lectureId, scan.scan_id, plan)
      navigate(`/lectures/${lectureId}/notebook`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function setAction(i: number, action: SyncAction) {
    setPlan((prev) => {
      const next = [...prev]
      next[i] = { ...next[i], action }
      return next
    })
  }

  function cycleAction(i: number) {
    const current = plan[i].action
    // A block without `new` can only be keep (nothing new to insert)
    if (!plan[i].new) {
      setAction(i, 'keep')
      return
    }
    const idx = ACTION_ORDER.indexOf(current)
    const next = ACTION_ORDER[(idx + 1) % ACTION_ORDER.length]
    // keep always allowed; attach only makes sense with an existing block
    if (next === 'attach' && !plan[i].block_id) {
      setAction(i, ACTION_ORDER[(idx + 2) % ACTION_ORDER.length])
      return
    }
    setAction(i, next)
  }

  const changedCount = plan.filter((p) => p.action !== 'keep').length
  const needsReview = plan.some((p) => p.needs_review)

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8 animate-fade-up">
      <Link to="/" className="text-sm text-brand-primary hover:underline">
        ← Библиотека
      </Link>
      <h1 className="mt-5 mb-3 text-2xl sm:text-3xl">Сканирование доски</h1>
      <p className="mb-6 text-sm text-neutral-500">
        Загрузите фотографию доски или тетради. Сохраняются записи, графики, схемы и их расположение. Материал добавляется на листы A4.
      </p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          onClick={() => inputRef.current?.click()}
          className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm hover:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
        >
          {file ? 'Выбрать другое фото' : 'Выбрать фото'}
        </button>
        <span className="self-center text-xs text-neutral-400">или Ctrl+V (вставьте фото из буфера)</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onPick}
          className="hidden"
        />
        {file && (
          <button
            onClick={analyse}
            disabled={loading}
            className="rounded-xl bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-50"
          >
            {loading ? 'Анализ…' : processed ? 'Проанализировать заново' : 'Обработать'}
          </button>
        )}
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      {(preview || scan) && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          {preview && (
            <figure className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
              <figcaption className="border-b border-neutral-100 px-3 py-1.5 text-xs text-neutral-500 dark:border-neutral-800">
                Оригинал
              </figcaption>
              <img
                src={preview}
                alt="Фото доски"
                className="max-h-80 w-full bg-neutral-50 object-contain dark:bg-neutral-950"
              />
            </figure>
          )}
          {processed && scan && (
            <figure className="overflow-hidden rounded-2xl border border-brand-border-light bg-white shadow-sm dark:border-indigo-900 dark:bg-neutral-900">
              <figcaption className="flex items-center justify-between border-b border-neutral-100 px-3 py-1.5 text-xs text-neutral-500 dark:border-neutral-800">
                <span>После обработки: конспект со схемами</span>
                <button
                  onClick={() => setShowProcessed((v) => !v)}
                  className="text-brand-primary hover:underline"
                >
                  {showProcessed ? 'скрыть' : 'показать'}
                </button>
              </figcaption>
              {showProcessed && (
                <img
                  src={scanPreviewUrl(scan.scan_id)}
                  alt="Обработанное изображение"
                  className="max-h-80 w-full bg-white object-contain dark:bg-neutral-950"
                />
              )}
            </figure>
          )}
        </div>
      )}

      {scan && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          {Number(scan.info?.duplicates_removed || 0) > 0 && (
            <p className="mb-3 rounded-lg bg-indigo-50 p-3 text-sm text-brand-primary-hover dark:bg-neutral-800 dark:text-indigo-300">
              Совпадающие записи удалены из нового снимка. Сохранённые страницы не изменены.
            </p>
          )}
          <h2 className="mb-1 text-base font-medium">
            Найдено фрагментов: {scan.blocks_found}
            <span className="ml-2 text-sm font-normal text-neutral-500">
              изменений к применению: {changedCount}
            </span>
          </h2>
          <p className="mb-4 text-xs text-neutral-500">
            Проверьте предложения: нажмите «изменить», чтобы переключить действие. Материал,
            стёртый с доски, остаётся в конспекте — дубликаты и полная перегенерация не создаются.
          </p>

          {needsReview && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Есть неоднозначные изменения. Проверьте их и подтвердите действие для каждого фрагмента.
            </div>
          )}

          <ul className="space-y-2">
            {plan.map((item, i) => (
              <li
                key={i}
                className="flex items-start justify-between gap-3 rounded-xl border border-neutral-100 px-3 py-2 text-sm dark:border-neutral-800"
              >
                <span className="min-w-0">
                  <span className="mr-2 inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-brand-primary-hover dark:bg-neutral-800 dark:text-indigo-300">
                    {ACTION_LABEL[item.action] ?? item.action}
                    {typeof item.confidence === 'number' && item.confidence < 0.6 && (
                      <span title="Низкая уверенность">⚠</span>
                    )}
                  </span>
                  <span className="text-neutral-600 dark:text-neutral-400">
                    <span className="whitespace-pre-wrap">{item.new?.ocr_text || item.block_id || '—'}</span>
                  </span>
                  <span className="block text-[11px] text-neutral-400" title={ACTION_HINT[item.action]}>
                    {item.reason || ACTION_HINT[item.action]}
                  </span>
                </span>
                <button
                  onClick={() => cycleAction(i)}
                  disabled={!item.new}
                  className="shrink-0 text-xs text-neutral-500 hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  изменить
                </button>
              </li>
            ))}
          </ul>

          {plan.length === 0 && (
            <p className="text-sm text-neutral-500">Доска пуста или не найдено рукописных фрагментов.</p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-neutral-500">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              Я проверил(а) предложенные изменения
            </label>
            <button
              onClick={apply}
              disabled={loading || (needsReview && !reviewed)}
              className="rounded-xl bg-brand-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-50"
            >
              Применить к конспекту
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
