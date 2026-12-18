import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { PlanItem, ScanPreviewResponse } from '../lib/types'

const ACTION_LABEL: Record<string, string> = {
  add: 'Добавить',
  update: 'Дополнить',
  replace: 'Заменить',
  keep: 'Оставить как есть',
}

export function ScanPage() {
  const { lectureId } = useParams<{ lectureId: string }>()
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [scan, setScan] = useState<ScanPreviewResponse | null>(null)
  const [plan, setPlan] = useState<PlanItem[]>([])
  const [file, setFile] = useState<File | null>(null)

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setScan(null)
    setError('')
  }

  async function analyse() {
    if (!file || !lectureId) return
    setLoading(true)
    setError('')
    try {
      const res = await api.previewScan(lectureId, file)
      setScan(res)
      setPlan(res.plan)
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
      window.location.href = `/lectures/${lectureId}/notebook`
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function toggleAction(i: number) {
    setPlan((prev) => {
      const next = [...prev]
      const item = { ...next[i] }
      if (item.action === 'keep' && item.new) item.action = 'add'
      else if (item.action === 'add') item.action = 'keep'
      else if (item.action === 'update') item.action = 'keep'
      else if (item.action === 'replace') item.action = 'keep'
      else if (item.action === 'keep' && item.block_id && !item.new) item.action = 'keep'
      next[i] = item
      return next
    })
  }

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8 animate-fade-up">
      <Link to="/" className="text-sm text-indigo-600 hover:underline">
        ← Библиотека
      </Link>
      <h1 className="mt-3 mb-2 text-xl font-semibold">Сканирование доски</h1>
      <p className="mb-6 text-sm text-neutral-500">
        Загрузите фотографию доски. Приложение сохранит оригинальный почерк и предложит, что
        добавить или исправить в конспекте.
      </p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          onClick={() => inputRef.current?.click()}
          className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm hover:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
        >
          Выбрать фото
        </button>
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
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? 'Анализ…' : 'Обработать'}
          </button>
        )}
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      {preview && (
        <div className="mb-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <img src={preview} alt="Фото доски" className="max-h-80 w-full object-contain bg-neutral-50 dark:bg-neutral-950" />
        </div>
      )}

      {scan && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="mb-1 text-base font-medium">
            Найдено изменений: {plan.length} (блоков: {scan.blocks_found})
          </h2>
          <p className="mb-4 text-xs text-neutral-500">
            Проверьте предложения — неоднозначные можно оставить как есть. Нажмите на действие, чтобы
            переключить.
          </p>
          <ul className="space-y-2">
            {plan.map((item, i) => (
              <li
                key={i}
                className="flex items-center justify-between gap-3 rounded-xl border border-neutral-100 px-3 py-2 text-sm dark:border-neutral-800"
              >
                <span>
                  <span className="mr-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700 dark:bg-neutral-800 dark:text-indigo-300">
                    {ACTION_LABEL[item.action] ?? item.action}
                  </span>
                  <span className="text-neutral-600 dark:text-neutral-400">
                    {item.new?.ocr_text || item.block_id || '—'}
                  </span>
                </span>
                <button
                  onClick={() => toggleAction(i)}
                  className="text-xs text-neutral-500 hover:text-indigo-600"
                >
                  изменить
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end">
            <button
              onClick={apply}
              disabled={loading}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Применить к конспекту
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
