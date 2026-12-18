import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type {
  TrainerAnalyzeResponse,
  TrainerConfig,
  TrainerQuestion,
} from '../lib/types'
import {
  CardsWidget,
  MatchWidget,
  OrderWidget,
  QuizWidget,
  DiagramWidget,
  type WidgetResult,
} from '../components/trainer/widgets'

type Phase = 'pick' | 'questions' | 'trainer'

export function TrainerPage() {
  const { lectureId } = useParams<{ lectureId?: string }>()
  const inputRef = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<Phase>('pick')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState<TrainerAnalyzeResponse | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [config, setConfig] = useState<TrainerConfig | null>(null)
  const [results, setResults] = useState<Record<string, WidgetResult>>({})

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    if (preview) URL.revokeObjectURL(preview)
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setAnalysis(null)
    setConfig(null)
    setResults({})
    setPhase('pick')
    setError('')
  }

  async function analyze() {
    if (!file) return
    setLoading(true)
    setError('')
    try {
      const res = await api.analyzeTrainer(file, lectureId)
      setAnalysis(res)
      setAnswers({})
      setPhase('questions')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function generate() {
    if (!analysis) return
    setLoading(true)
    setError('')
    try {
      const res = await api.answerTrainer(analysis.trainer_id, answers)
      setConfig(res.config)
      setPhase('trainer')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function answer(qid: string, value: string) {
    setAnswers((prev) => ({ ...prev, [qid]: value }))
  }

  async function onWidgetDone(widgetId: string, r: WidgetResult) {
    setResults((prev) => ({ ...prev, [widgetId]: r }))
    if (analysis) {
      try {
        await api.saveAttempt(analysis.trainer_id, r.correct, r.total)
      } catch {
        /* attempt logging is best-effort */
      }
    }
  }

  const totalCorrect = Object.values(results).reduce((s, r) => s + r.correct, 0)
  const totalQuestions = Object.values(results).reduce((s, r) => s + r.total, 0)

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-8 animate-fade-up">
      <Link to="/" className="text-sm text-indigo-600 hover:underline">
        ← Библиотека
      </Link>
      <h1 className="mt-3 mb-2 text-xl font-semibold">Тренажёр по фото</h1>
      <p className="mb-6 text-sm text-neutral-500">
        Загрузи фото лекции — приложение поймёт тему, задаст пару вопросов и соберёт
        интерактивный тренажёр прямо здесь.
      </p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          onClick={() => inputRef.current?.click()}
          className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm hover:border-indigo-400 dark:border-neutral-700 dark:bg-neutral-900"
        >
          {file ? 'Выбрать другое фото' : 'Выбрать фото'}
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
            onClick={analyze}
            disabled={loading}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? 'Анализ…' : 'Сделать тренажёр'}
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
                className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {loading ? 'Собираем тренажёр…' : 'Собрать тренажёр'}
              </button>
            </div>
          )}

          {analysis.questions.length === 0 && (
            <button
              onClick={generate}
              disabled={loading}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {loading ? 'Собираем тренажёр…' : 'Собрать тренажёр'}
            </button>
          )}
        </section>
      )}

      {phase === 'trainer' && config && analysis && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{config.title}</h2>
            {analysis.source === 'fallback' && (
              <span className="text-xs text-neutral-400">
                Демо-режим (нет ключа модели)
              </span>
            )}
          </div>

          {config.widgets.map((w) => {
            switch (w.type) {
              case 'diagram':
                return <DiagramWidget key={w.id} widget={w} />
              case 'quiz':
                return (
                  <QuizWidget key={w.id} widget={w} onDone={(r) => onWidgetDone(w.id, r)} />
                )
              case 'match':
                return (
                  <MatchWidget key={w.id} widget={w} onDone={(r) => onWidgetDone(w.id, r)} />
                )
              case 'order':
                return (
                  <OrderWidget key={w.id} widget={w} onDone={(r) => onWidgetDone(w.id, r)} />
                )
              case 'cards':
                return <CardsWidget key={w.id} widget={w} />
              default:
                return null
            }
          })}

          {totalQuestions > 0 && (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Итог по пройденным заданиям: {totalCorrect} из {totalQuestions}
            </p>
          )}
        </div>
      )}

      {phase === 'pick' && analysis && analysis.questions.length === 0 && (
        <button
          onClick={generate}
          disabled={loading}
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          Собрать тренажёр
        </button>
      )}
    </div>
  )
}
