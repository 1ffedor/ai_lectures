import { useMemo, useState } from 'react'
import type {
  CardsWidget as CardsWidgetType,
  MatchWidget as MatchWidgetType,
  OrderWidget as OrderWidgetType,
  QuizWidget as QuizWidgetType,
} from '../../lib/types'

export type WidgetResult = { correct: number; total: number }

const cardBase =
  'rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900'

function shuffle<T>(arr: T[], seed = 7): T[] {
  const out = [...arr]
  let s = seed
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280
    const j = s % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function QuizWidget({ widget, onDone }: { widget: QuizWidgetType; onDone?: (r: WidgetResult) => void }) {
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [checked, setChecked] = useState(false)

  const score = widget.questions.filter((q, i) => answers[i] === q.correct).length

  function choose(qi: number, oi: number) {
    if (checked) return
    setAnswers((prev) => ({ ...prev, [qi]: oi }))
  }

  function check() {
    setChecked(true)
    onDone?.({ correct: score, total: widget.questions.length })
  }

  return (
    <section className={cardBase} data-testid="quiz-widget">
      <h3 className="mb-3 text-base font-medium">Викторина</h3>
      <ol className="space-y-4">
        {widget.questions.map((q, qi) => (
          <li key={qi} className="rounded-xl border border-neutral-100 p-3 dark:border-neutral-800">
            <p className="mb-2 text-sm font-medium">{q.question}</p>
            <div className="flex flex-col gap-1.5">
              {q.options.map((opt, oi) => {
                const selected = answers[qi] === oi
                const isCorrect = oi === q.correct
                const showCorrect = checked && isCorrect
                const showWrong = checked && selected && !isCorrect
                return (
                  <button
                    key={oi}
                    onClick={() => choose(qi, oi)}
                    disabled={checked}
                    className={[
                      'rounded-lg border px-3 py-1.5 text-left text-sm transition',
                      selected && !checked ? 'border-indigo-400 bg-indigo-50 dark:bg-neutral-800' : '',
                      showCorrect ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40' : '',
                      showWrong ? 'border-red-400 bg-red-50 dark:bg-red-950/40' : '',
                      'hover:border-indigo-400 disabled:cursor-default',
                    ].join(' ')}
                  >
                    {opt}
                  </button>
                )
              })}
            </div>
            {checked && q.explanation && (
              <p className="mt-2 text-xs text-neutral-500">{q.explanation}</p>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-4 flex items-center gap-3">
        {!checked ? (
          <button
            onClick={check}
            disabled={Object.keys(answers).length < widget.questions.length}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Проверить
          </button>
        ) : (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Результат: {score} из {widget.questions.length}
          </p>
        )}
      </div>
    </section>
  )
}

export function MatchWidget({ widget, onDone }: { widget: MatchWidgetType; onDone?: (r: WidgetResult) => void }) {
  const rightItems = useMemo(() => shuffle(widget.pairs.map((p) => p.right)), [widget])
  const [selectedLeft, setSelectedLeft] = useState<number | null>(null)
  const [matched, setMatched] = useState<Record<number, string>>({})
  const done = Object.keys(matched).length === widget.pairs.length

  function pickRight(right: string) {
    if (selectedLeft === null || done) return
    setMatched((prev) => {
      const next = { ...prev, [selectedLeft]: right }
      if (Object.keys(next).length === widget.pairs.length) {
        const correct = widget.pairs.filter((p, i) => next[i] === p.right).length
        onDone?.({ correct, total: widget.pairs.length })
      }
      return next
    })
    setSelectedLeft(null)
  }

  const correct = widget.pairs.filter((p, i) => matched[i] === p.right).length

  return (
    <section className={cardBase} data-testid="match-widget">
      <h3 className="mb-1 text-base font-medium">Сопоставление</h3>
      {widget.instruction && <p className="mb-3 text-xs text-neutral-500">{widget.instruction}</p>}
      <div className="grid grid-cols-2 gap-3">
        <ul className="space-y-1.5">
          {widget.pairs.map((p, i) => {
            const chosen = matched[i]
            return (
              <li key={i}>
                <button
                  onClick={() => setSelectedLeft(i)}
                  disabled={!!chosen}
                  className={[
                    'w-full rounded-lg border px-3 py-1.5 text-left text-sm',
                    selectedLeft === i ? 'border-indigo-400 bg-indigo-50 dark:bg-neutral-800' : '',
                    chosen ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40' : '',
                    'hover:border-indigo-400 disabled:cursor-default',
                  ].join(' ')}
                >
                  {p.left}
                  {chosen && <span className="ml-2 text-xs text-neutral-500">→ {chosen}</span>}
                </button>
              </li>
            )
          })}
        </ul>
        <ul className="space-y-1.5">
          {rightItems.map((r) => {
            const used = Object.values(matched).includes(r)
            return (
              <li key={r}>
                <button
                  onClick={() => pickRight(r)}
                  disabled={used}
                  className={[
                    'w-full rounded-lg border border-neutral-200 px-3 py-1.5 text-left text-sm dark:border-neutral-700',
                    used ? 'opacity-40' : 'hover:border-indigo-400',
                  ].join(' ')}
                >
                  {r}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      {done && (
        <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
          Верно: {correct} из {widget.pairs.length}
        </p>
      )}
    </section>
  )
}

export function OrderWidget({ widget, onDone }: { widget: OrderWidgetType; onDone?: (r: WidgetResult) => void }) {
  const initial = useMemo(() => shuffle(widget.items), [widget])
  const [order, setOrder] = useState<string[]>(initial)
  const [checked, setChecked] = useState(false)

  function move(i: number, dir: -1 | 1) {
    const j = i + dir
    if (j < 0 || j >= order.length || checked) return
    setOrder((prev) => {
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  function check() {
    const correct = order.filter((item, i) => item === widget.items[i]).length
    setChecked(true)
    onDone?.({ correct, total: widget.items.length })
  }

  return (
    <section className={cardBase} data-testid="order-widget">
      <h3 className="mb-1 text-base font-medium">Порядок</h3>
      {widget.instruction && <p className="mb-3 text-xs text-neutral-500">{widget.instruction}</p>}
      <ol className="space-y-1.5">
        {order.map((item, i) => (
          <li
            key={item}
            className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm dark:border-neutral-800"
          >
            <span>
              {i + 1}. {item}
            </span>
            {!checked && (
              <span className="flex gap-1">
                <button onClick={() => move(i, -1)} className="px-1 text-neutral-400 hover:text-indigo-600" title="Выше">
                  ↑
                </button>
                <button onClick={() => move(i, 1)} className="px-1 text-neutral-400 hover:text-indigo-600" title="Ниже">
                  ↓
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-3">
        {!checked ? (
          <button
            onClick={check}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Проверить
          </button>
        ) : (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Совпало позиций: {order.filter((it, i) => it === widget.items[i]).length} из {widget.items.length}
          </p>
        )}
      </div>
    </section>
  )
}

export function CardsWidget({ widget }: { widget: CardsWidgetType; onDone?: (r: WidgetResult) => void }) {
  const [flipped, setFlipped] = useState<Record<number, boolean>>({})
  return (
    <section className={cardBase} data-testid="cards-widget">
      <h3 className="mb-3 text-base font-medium">Карточки</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {widget.cards.map((c, i) => (
          <button
            key={i}
            onClick={() => setFlipped((p) => ({ ...p, [i]: !p[i] }))}
            className="min-h-[72px] rounded-xl border border-neutral-200 p-3 text-left text-sm hover:border-indigo-400 dark:border-neutral-800"
          >
            <span className="block text-xs text-neutral-400">{flipped[i] ? 'определение' : 'термин'}</span>
            <span className="mt-1 block">{flipped[i] ? c.back : c.front}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
