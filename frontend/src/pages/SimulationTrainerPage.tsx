import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useClipboardImage } from '../lib/useClipboardImage'

type Simulation = { trainer_id: string; title: string; html: string }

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

  useEffect(() => {
    if (!savedId || simulation?.trainer_id === savedId) return
    let active = true
    api.getSimulation(savedId).then((data) => {
      if (active) setSimulation(data)
    }).catch((e) => { if (active) setError(e.message) })
    return () => { active = false }
  }, [savedId, simulation?.trainer_id])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function acceptPhoto(f: File) {
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setSimulation(null)
    setParams({})
    setError('')
    setShowCode(false)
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
      setSimulation(result)
      setParams({ simulation: result.trainer_id })
    } catch (e) {
      setError((e as Error).message)
    } finally { setLoading(false) }
  }

  function download() {
    if (!simulation) return
    const url = URL.createObjectURL(new Blob([isolatedHtml(simulation.html)], { type: 'text/html;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'simulation.html'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <Link to="/" className="text-sm text-indigo-600 hover:underline">← Библиотека</Link>
      <h1 className="mt-5 mb-3 text-2xl sm:text-3xl">Интерактивная лаборатория из фото</h1>
      <p className="mb-6 text-sm text-neutral-500">Загрузи фото доски и запусти работающую модель изучаемой темы.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Link to={lectureId ? `/lectures/${lectureId}/trainers` : '/trainers'} className="rounded-xl border border-indigo-200 px-4 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300">Сохранённые тренажёры</Link>
        <button disabled={loading} onClick={() => inputRef.current?.click()} className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm disabled:opacity-50 dark:bg-neutral-900">
          {file ? 'Выбрать другое фото' : 'Выбрать фото'}
        </button>
        <span className="hidden self-center text-xs text-neutral-400 sm:inline">или Ctrl+V (вставьте фото из буфера)</span>
        <input ref={inputRef} type="file" accept="image/*" onChange={onPick} className="hidden" />
        {file && <button onClick={generate} disabled={loading} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {loading ? 'Генерируем приложение…' : 'Сделать тренажёр'}
        </button>}
      </div>
      {loading && <p role="status" className="mb-4 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700">Модель пишет и собирает приложение. Обычно это занимает несколько минут.</p>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
      {preview && <details open={!simulation} className="mb-5 rounded-xl border border-neutral-200 p-3">
        <summary className="cursor-pointer text-sm">Фото лекции</summary>
        <img src={preview} alt="Фото лекции" className="mt-3 max-h-80 w-full object-contain" />
      </details>}
      {simulation && <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{simulation.title}</h2>
          <div className="flex flex-wrap gap-2">
            <span className="self-center text-xs text-neutral-500">Сохранён в библиотеке</span>
            <button onClick={() => setReset((n) => n + 1)} className="rounded-lg border px-3 py-2 text-sm">Сбросить</button>
            <button onClick={() => setShowCode(!showCode)} className="rounded-lg border px-3 py-2 text-sm">{showCode ? 'Скрыть код' : 'Исходный код'}</button>
            <button onClick={download} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white">Скачать HTML</button>
          </div>
        </div>
        <iframe key={simulation.trainer_id + '-' + reset} title="Интерактивная симуляция" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={isolatedHtml(simulation.html)} className="block w-full rounded-xl border border-neutral-200 bg-white" style={{ height: 'max(760px, 85vh)' }} />
        {showCode && <textarea readOnly aria-label="Исходный код приложения" value={simulation.html} className="h-72 w-full rounded-xl border p-3 font-mono text-xs" />}
      </section>}
    </div>
  )
}
