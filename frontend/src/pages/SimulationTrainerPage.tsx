import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useClipboardImage } from '../lib/useClipboardImage'
import type { SimulationLogEvent, SimulationState } from '../lib/types'
import { SimulationHost } from '../components/SimulationHost'
import { GenerationLog } from '../components/GenerationLog'

type Simulation = SimulationState

const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'">`

function isolatedHtml(html: string) {
  return /<head\b[^>]*>/i.test(html)
    ? html.replace(/<head\b[^>]*>/i, (head) => head + policy)
    : html.replace(/<html\b[^>]*>/i, (tag) => tag + '<head>' + policy + '</head>')
}

export function SimulationTrainerPage() {
  const { lectureId } = useParams<{ lectureId?: string }>()
  const [params, setParams] = useSearchParams()
  const savedId = params.get('simulation')
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [simulation, setSimulation] = useState<Simulation | null>(null)
  const [reset, setReset] = useState(0)
  const [showCode, setShowCode] = useState(false)
  const [log, setLog] = useState<SimulationLogEvent[]>([])

  const generating = simulation?.status === 'generating' || simulation?.pending === true
  // While the model streams HTML we can show a live draft of the app once it
  // looks complete enough (closing </html> has arrived) to execute safely.
  const draftHtml =
    generating && typeof simulation?.draft_html === 'string' && simulation.draft_html.includes('</html>')
      ? simulation.draft_html
      : ''

  // Load (or resume) a simulation by id — works even after leaving the page,
  // because the backend keeps generating in the background.
  const loadSimulation = useCallback(async (id: string, active: () => boolean) => {
    try {
      const data = await api.getSimulation(id)
      if (!active()) return
      setSimulation(data)
      if (data.events?.length) setLog(data.events)
    } catch (e) {
      if (active()) setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    if (!savedId) return
    if (simulation?.trainer_id === savedId && simulation.status === 'ready') return
    let alive = true
    void loadSimulation(savedId, () => alive)
    return () => { alive = false }
  }, [savedId, simulation?.trainer_id, simulation?.status, loadSimulation])

  // Subscribe to the server-sent progress stream while generation is running.
  // Falls back to polling if EventSource is not available (e.g. tests).
  useEffect(() => {
    if (!generating || !simulation?.trainer_id) return
    const id = simulation.trainer_id
    let alive = true
    let timer: number | undefined

    if (typeof EventSource !== 'undefined') {
      const source = new EventSource(`/api/trainer/${id}/events`)
      source.onmessage = (message) => {
        if (!alive) return
        try {
          const data = JSON.parse(message.data)
          if (data.events?.length) setLog(data.events)
          if (data.status === 'ready') {
            setSimulation({ trainer_id: id, status: 'ready', title: data.title || '', html: data.html || '', events: data.events })
            source.close()
          } else if (data.status === 'error') {
            setSimulation({ trainer_id: id, status: 'error', title: '', html: '', error: data.error, events: data.events })
            source.close()
          } else if (data.status === 'generating') {
            setSimulation((prev) => (prev && prev.trainer_id === id ? {
              ...prev,
              status: 'generating',
              progress: { chars: Number(data.chars || 0), stage: data.stage || '' },
            } : prev))
          }
        } catch { /* ignore malformed events */ }
      }
      source.onerror = () => { source.close() }
      return () => { alive = false; source.close() }
    }

    // Poll fallback
    timer = window.setInterval(() => { void loadSimulation(id, () => alive) }, 1500)
    return () => { alive = false; if (timer) window.clearInterval(timer) }
  }, [generating, simulation?.trainer_id, loadSimulation])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function acceptPhoto(f: File) {
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setSimulation(null)
    setParams({})
    setError('')
    setShowCode(false)
    setLog([])
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) acceptPhoto(f)
  }

  useClipboardImage(acceptPhoto, !loading)

  async function generate() {
    if (!file) return
    setLoading(true)
    setError('')
    try {
      const result = await api.simulateTrainer(file, lectureId)
      // The card is created immediately; keep the id in the URL so generation
      // survives navigation and the user can return to it.
      setSimulation({ ...result, status: result.status ?? 'generating' })
      setParams({ simulation: result.trainer_id })
      setLog([])
    } catch (e) {
      setError((e as Error).message)
    } finally { setLoading(false) }
  }

  function download() {
    if (!simulation?.html) return
    const url = URL.createObjectURL(new Blob([isolatedHtml(simulation.html)], { type: 'text/html;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'simulation.html'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const progress = simulation?.progress
  const chars = progress?.chars ?? simulation?.draft_chars ?? 0
  const stage = progress?.stage || ''

  return (
    <div className="mx-auto w-full max-w-[1400px] p-4 sm:p-8">
      <Link to="/" className="text-sm text-brand-primary hover:underline">← Библиотека</Link>
      <h1 className="mt-5 mb-3 text-2xl sm:text-3xl">Интерактивная лаборатория из фото</h1>
      <p className="mb-6 text-sm text-neutral-500">Загрузи фото доски и запусти работающую модель изучаемой темы.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Link to={lectureId ? `/lectures/${lectureId}/trainers` : '/trainers'} className="rounded-xl border border-brand-border-light px-4 py-2 text-sm font-medium text-brand-primary hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300">Сохранённые тренажёры</Link>
        <button disabled={loading || generating} onClick={() => inputRef.current?.click()} className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm disabled:opacity-50 dark:bg-neutral-900">
          {file ? 'Выбрать другое фото' : 'Выбрать фото'}
        </button>
        <span className="hidden self-center text-xs text-neutral-400 sm:inline">или Ctrl+V (вставьте фото из буфера)</span>
        <input ref={inputRef} type="file" accept="image/*" onChange={onPick} className="hidden" />
        {file && <button onClick={generate} disabled={loading || generating} className="rounded-xl bg-brand-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {loading ? 'Создаём…' : generating ? 'Генерация…' : 'Сделать тренажёр'}
        </button>}
      </div>
      {generating && <p role="status" className="mb-4 rounded-lg bg-indigo-50 p-3 text-sm text-brand-primary-hover">
        Тренажёр генерируется в фоне. Можно перейти на другую вкладку или страницу — генерация продолжится, а карточка появится в списке тренажёров.
        {chars ? ` Получено ${chars.toLocaleString('ru-RU')} символов.` : ''}
      </p>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
      {preview && <details open={!simulation} className="mb-5 rounded-xl border border-neutral-200 p-3">
        <summary className="cursor-pointer text-sm">Фото лекции</summary>
        <img src={preview} alt="Фото лекции" className="mt-3 max-h-80 w-full object-contain" />
      </details>}
      {simulation?.status === 'error' && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
          {simulation.error || 'Не удалось создать тренажёр. Попробуйте ещё раз.'}
        </p>
      )}

      {generating && <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <section className="min-w-0 space-y-2">
          {draftHtml
            ? <>
                <p className="text-xs text-neutral-500">Предпросмотр — приложение ещё дописывается…</p>
                <SimulationHost html={draftHtml} resetKey={reset} />
              </>
            : <div className="rounded-xl border border-neutral-200 bg-white p-4 text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
                Модель пишет приложение. Первые строки HTML появятся здесь, как только начнут приходить.
              </div>}
        </section>
        <GenerationLog events={log} chars={chars} stage={stage} active={generating} />
      </div>}

      {simulation && simulation.status === 'ready' && simulation.html && <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{simulation.title}</h2>
          <div className="flex flex-wrap gap-2">
            <span className="self-center text-xs text-neutral-500">Сохранён в библиотеке</span>
            <button onClick={() => setReset((n) => n + 1)} className="rounded-lg border px-3 py-2 text-sm">Сбросить</button>
            <button onClick={() => setShowCode(!showCode)} className="rounded-lg border px-3 py-2 text-sm">{showCode ? 'Скрыть код' : 'Исходный код'}</button>
            <button onClick={download} className="rounded-lg bg-brand-primary px-3 py-2 text-sm text-white">Скачать HTML</button>
          </div>
        </div>
        <SimulationHost html={simulation.html} resetKey={reset} />
        {showCode && <textarea readOnly aria-label="Исходный код приложения" value={simulation.html} className="h-72 w-full rounded-xl border p-3 font-mono text-xs" />}
      </section>}
    </div>
  )
}
