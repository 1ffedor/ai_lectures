import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type {
  TrainerAnalyzeResponse,
  TrainerApp,
  TrainerQuestion,
} from '../lib/types'
import { AppHost } from '../components/trainer/AppHost'
import { useClipboardImage } from '../lib/useClipboardImage'

type Phase = 'pick' | 'questions' | 'app'

type LogEntry = { time: string; text: string; kind?: 'info' | 'ok' | 'warn' }

function nowLabel(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function LegacyTrainerPage() {
  const { lectureId } = useParams<{ lectureId?: string }>()
  const inputRef = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<Phase>('pick')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState<TrainerAnalyzeResponse | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [app, setApp] = useState<TrainerApp | null>(null)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState('')

  useEffect(() => {
    api
      .trainerModels()
      .then((r) => {
        setModels(r.models)
        setModel((cur) => cur || r.default)
      })
      .catch(() => {})
  }, [])

  function log(text: string, kind: LogEntry['kind'] = 'info') {
    setLogs((prev) => [...prev, { time: nowLabel(), text, kind }])
  }

  const logEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    logEndRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [logs, loading])

  function acceptPhoto(f: File) {
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setAnalysis(null)
    setApp(null)
    setPhase('pick')
    setError('')
    setLogs([{ time: nowLabel(), text: `Выбрано фото: ${f.name} (${Math.round(f.size / 1024)} КБ)` }])
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) acceptPhoto(f)
  }

  useClipboardImage((f) => {
    log(`Фото вставлено из буфера: ${f.name} (${Math.round(f.size / 1024)} КБ)`)
    acceptPhoto(f)
  }, !loading)

  async function analyze() {
    if (!file) return
    setLoading(true)
    setError('')
    const t0 = performance.now()
    log('Анализ фото: отправка в vision-модель…')
    try {
      const res = await api.analyzeTrainer(file, lectureId, model || undefined)
      const dt = ((performance.now() - t0) / 1000).toFixed(1)
      log(
        `Тема определена: «${res.topic}» (${res.source === 'fallback' ? 'fallback, без модели' : 'LLM'}) — ${dt}с`,
        'ok',
      )
      if (res.questions.length) log(`Задано уточняющих вопросов: ${res.questions.length}`)
      setAnalysis(res)
      setAnswers({})
      setPhase('questions')
    } catch (e) {
      log(`Ошибка анализа: ${(e as Error).message}`, 'warn')
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function generate() {
    if (!analysis) return
    setLoading(true)
    setError('')
    const t0 = performance.now()
    log('Генерация интерактивного приложения: LLM строит модель системы…')
    try {
      const res = await api.answerTrainer(analysis.trainer_id, answers, model || undefined)
      const dt = ((performance.now() - t0) / 1000).toFixed(1)
      const kb = Math.round(((res.app.html.length + res.app.css.length + res.app.javascript.length) / 1024) * 10) / 10
      log(
        `Приложение готово: «${res.app.title}» (${res.app.type}, ${kb} КБ кода) — ${dt}с`,
        'ok',
      )
      setApp(res.app)
      setPhase('app')
    } catch (e) {
      log(`Ошибка генерации: ${(e as Error).message}`, 'warn')
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function answer(qid: string, value: string) {
    setAnswers((prev) => ({ ...prev, [qid]: value }))
  }

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-8 animate-fade-up">
      <Link to="/" className="text-sm text-brand-primary hover:underline">
        ← Библиотека
      </Link>
      <div className="mt-3 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <h1 className="mb-3 text-2xl sm:text-3xl">Интерактивная модель по фото</h1>
          <p className="mb-6 text-sm text-neutral-500">
            Загрузи фото лекции — приложение поймёт тему, задаст пару вопросов и соберёт
            работающую интерактивную модель, с которой можно взаимодействовать прямо здесь.
          </p>

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Link to={lectureId ? `/lectures/${lectureId}/trainers` : '/trainers'} className="rounded-xl border border-brand-border-light px-4 py-2 text-sm font-medium text-brand-primary hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300">Сохранённые тренажёры</Link>
            <button
              onClick={() => inputRef.current?.click()}
              className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm hover:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
            >
              {file ? 'Выбрать другое фото' : 'Выбрать фото'}
            </button>
            <span className="hidden text-xs text-neutral-400 sm:inline">или Ctrl+V (вставьте фото из буфера)</span>
            {models.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                Модель
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  disabled={loading}
                  data-testid="trainer-model-select"
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
                onClick={analyze}
                disabled={loading}
                className="rounded-xl bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-50"
              >
                {loading ? 'Анализ…' : 'Сделать модель'}
              </button>
            )}
          </div>

          {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}

          {preview && (
            <figure className="mb-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
              <figcaption className="border-b border-neutral-100 px-3 py-1.5 text-xs text-neutral-500 dark:border-neutral-800">
                Фото лекции
              </figcaption>
              <img
                src={preview}
                alt="Фото лекции"
                className="max-h-80 w-full bg-neutral-50 object-contain dark:bg-neutral-950"
              />
            </figure>
          )}

          {phase === 'questions' && analysis && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
              <p className="text-xs uppercase tracking-wide text-neutral-400">Тема</p>
              <h2 className="mb-1 text-base font-medium">{analysis.topic}</h2>
              {analysis.summary && <p className="mb-4 text-sm text-neutral-500">{analysis.summary}</p>}

              {analysis.questions.length > 0 && (
                <div className="space-y-4">
                  {analysis.questions.map((q: TrainerQuestion) => (
                    <fieldset key={q.id}>
                      <legend className="mb-1.5 text-sm font-medium">{q.question}</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {q.options.map((opt) => (
                          <button
                            key={opt}
                            onClick={() => answer(q.id, opt)}
                            className={[
                              'rounded-lg border px-3 py-1.5 text-sm',
                              answers[q.id] === opt
                                ? 'border-indigo-400 bg-indigo-50 dark:bg-neutral-800'
                                : 'border-neutral-200 hover:border-indigo-400 dark:border-neutral-700',
                            ].join(' ')}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      {q.allow_custom && (
                        <input
                          value={answers[q.id] && !q.options.includes(answers[q.id]) ? answers[q.id] : ''}
                          onChange={(e) => answer(q.id, e.target.value)}
                          placeholder="или впиши свой вариант…"
                          className="mt-2 w-full max-w-sm rounded-lg border border-neutral-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
                        />
                      )}
                    </fieldset>
                  ))}
                  <button
                    onClick={generate}
                    disabled={loading}
                    className="rounded-xl bg-brand-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-50"
                  >
                    {loading ? 'Собираем модель…' : 'Собрать модель'}
                  </button>
                </div>
              )}

              {analysis.questions.length === 0 && (
                <button
                  onClick={generate}
                  disabled={loading}
                  className="rounded-xl bg-brand-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-50"
                >
                  {loading ? 'Собираем модель…' : 'Собрать модель'}
                </button>
              )}
            </section>
          )}

          {phase === 'app' && app && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">{app.title}</h2>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-500 dark:bg-neutral-800">
                  {app.type}
                </span>
              </div>
              {app.description && <p className="text-sm text-neutral-500">{app.description}</p>}
              <AppHost app={app} />
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
              <h2 className="text-xs font-medium uppercase tracking-wide text-neutral-400">Логи</h2>
              {logs.length > 0 && (
                <button
                  onClick={() => setLogs([])}
                  className="text-[11px] text-neutral-400 hover:text-brand-primary"
                >
                  очистить
                </button>
              )}
            </div>
            <div
              className="max-h-[60vh] overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed"
              data-testid="trainer-logs"
            >
              {logs.length === 0 && (
                <p className="text-neutral-400">Пока пусто — логи появятся здесь.</p>
              )}
              {logs.map((l, i) => (
                <div key={i} className="flex gap-1.5">
                  <span className="shrink-0 text-neutral-400">{l.time}</span>
                  <span
                    className={
                      l.kind === 'ok'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : l.kind === 'warn'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-neutral-600 dark:text-neutral-300'
                    }
                  >
                    {l.text}
                  </span>
                </div>
              ))}
              {loading && (
                <div className="mt-1 flex items-center gap-1.5 text-brand-primary dark:text-indigo-400">
                  <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-brand-primary" />
                  ждём ответ модели…
                </div>
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
