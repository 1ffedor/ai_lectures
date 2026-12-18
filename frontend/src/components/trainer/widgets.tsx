import { useMemo, useState } from 'react'
import type {
  CardsWidget as CardsWidgetType,
  DiagramWidget as DiagramWidgetType,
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

type Box = { x: number; y: number; w: number; h: number }

const GROUP_COLORS: Record<string, { fill: string; stroke: string }> = {
  device: { fill: '#fef3c7', stroke: '#d97706' },
  controller: { fill: '#e0e7ff', stroke: '#4f46e5' },
  cpu: { fill: '#dcfce7', stroke: '#16a34a' },
  bus: { fill: '#f1f5f9', stroke: '#64748b' },
  other: { fill: '#f8fafc', stroke: '#94a3b8' },
}

/**
 * Layered diagram: compute depth per node (longest path from sources),
 * distribute into columns, lay nodes vertically inside each column.
 */
function layoutDiagram(widget: DiagramWidgetType): {
  boxes: Map<string, Box>
  width: number
  height: number
} {
  const ids = widget.nodes.map((n) => n.id)
  const adj = new Map<string, string[]>()
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]))
  for (const e of widget.edges) {
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from)!.push(e.to)
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1)
  }
  const level = new Map<string, number>(ids.map((id) => [id, 0]))
  const queue = ids.filter((id) => (indeg.get(id) ?? 0) === 0)
  const seen = new Set<string>()
  while (queue.length) {
    const cur = queue.shift()!
    if (seen.has(cur)) continue
    seen.add(cur)
    for (const nxt of adj.get(cur) ?? []) {
      level.set(nxt, Math.max(level.get(nxt) ?? 0, (level.get(cur) ?? 0) + 1))
      queue.push(nxt)
    }
  }
  const maxLevel = Math.max(0, ...ids.map((id) => level.get(id) ?? 0))
  const byLevel = new Map<number, string[]>()
  for (const id of ids) {
    const l = level.get(id) ?? 0
    if (!byLevel.has(l)) byLevel.set(l, [])
    byLevel.get(l)!.push(id)
  }

  const NODE_W = 150
  const NODE_H = 56
  const COL_GAP = 90
  const ROW_GAP = 26
  const PAD = 24
  const boxes = new Map<string, Box>()

  for (const [l, groupIds] of byLevel) {
    const colH = groupIds.length * NODE_H + (groupIds.length - 1) * ROW_GAP
    const totalH = Math.max(...[...byLevel.values()].map((g) => g.length)) * NODE_H +
      (Math.max(...[...byLevel.values()].map((g) => g.length)) - 1) * ROW_GAP
    groupIds.forEach((id, i) => {
      boxes.set(id, {
        x: PAD + l * (NODE_W + COL_GAP),
        y: PAD + (totalH - colH) / 2 + i * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      })
    })
  }

  const width = PAD * 2 + (maxLevel + 1) * NODE_W + maxLevel * COL_GAP
  const height = PAD * 2 + Math.max(1, ...[...byLevel.values()].map((g) => g.length)) * (NODE_H + ROW_GAP)
  return { boxes, width, height }
}

export function DiagramWidget({ widget }: { widget: DiagramWidgetType; onDone?: (r: WidgetResult) => void }) {
  const [selected, setSelected] = useState<string | null>(null)
  const { boxes, width, height } = useMemo(() => layoutDiagram(widget), [widget])
  const nodeById = useMemo(() => new Map(widget.nodes.map((n) => [n.id, n])), [widget])
  const selectedNode = selected ? nodeById.get(selected) : null

  const connected = useMemo(() => {
    if (!selected) return null
    const set = new Set<string>([selected])
    for (const e of widget.edges) {
      if (e.from === selected) set.add(e.to)
      if (e.to === selected) set.add(e.from)
    }
    return set
  }, [selected, widget.edges])

  return (
    <section className={cardBase} data-testid="diagram-widget">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-base font-medium">{widget.title || 'Схема с доски'}</h3>
        <span className="text-xs text-neutral-400">Нажми на блок, чтобы узнать подробнее</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-neutral-100 bg-neutral-50/60 p-2 dark:border-neutral-800 dark:bg-neutral-950/40">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="img"
          aria-label={widget.title || 'Схема'}
          style={{ maxWidth: '100%', height: 'auto' }}
        >
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
            </marker>
            <marker id="arrow-hl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#4f46e5" />
            </marker>
          </defs>

          {widget.edges.map((e, i) => {
            const a = boxes.get(e.from)
            const b = boxes.get(e.to)
            if (!a || !b) return null
            const ax = a.x + a.w
            const ay = a.y + a.h / 2
            const bx = b.x
            const by = b.y + b.h / 2
            const isHl = !connected || (connected.has(e.from) && connected.has(e.to))
            const midX = (ax + bx) / 2
            const path = `M ${ax} ${ay} C ${midX} ${ay}, ${midX} ${by}, ${bx} ${by}`
            return (
              <g key={i} opacity={isHl ? 1 : 0.25}>
                <path
                  d={path}
                  fill="none"
                  stroke={isHl ? '#4f46e5' : '#64748b'}
                  strokeWidth={isHl ? 2 : 1.5}
                  strokeDasharray={e.style === 'dashed' ? '6 4' : undefined}
                  markerEnd={isHl ? 'url(#arrow-hl)' : 'url(#arrow)'}
                />
                {e.label && (
                  <text
                    x={midX}
                    y={(ay + by) / 2 - 4}
                    textAnchor="middle"
                    fontSize="11"
                    fill={isHl ? '#4f46e5' : '#64748b'}
                    className="select-none"
                  >
                    {e.label}
                  </text>
                )}
              </g>
            )
          })}

          {widget.nodes.map((n) => {
            const b = boxes.get(n.id)
            if (!b) return null
            const colors = GROUP_COLORS[n.group ?? 'other'] ?? GROUP_COLORS.other
            const isSel = selected === n.id
            const dim = connected && !connected.has(n.id)
            return (
              <g
                key={n.id}
                transform={`translate(${b.x},${b.y})`}
                onClick={() => setSelected(isSel ? null : n.id)}
                style={{ cursor: 'pointer', opacity: dim ? 0.3 : 1, transition: 'opacity .15s' }}
                data-testid={`diagram-node-${n.id}`}
              >
                <rect
                  width={b.w}
                  height={b.h}
                  rx={10}
                  fill={colors.fill}
                  stroke={isSel ? '#4f46e5' : colors.stroke}
                  strokeWidth={isSel ? 2.5 : 1.5}
                />
                <text
                  x={b.w / 2}
                  y={n.detail ? b.h / 2 - 4 : b.h / 2 + 4}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="600"
                  fill="#0f172a"
                  className="select-none"
                >
                  {n.label}
                </text>
                {n.detail && (
                  <text
                    x={b.w / 2}
                    y={b.h / 2 + 14}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#475569"
                    className="select-none"
                  >
                    {n.detail.length > 26 ? n.detail.slice(0, 25) + '…' : n.detail}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-sm dark:border-indigo-900 dark:bg-neutral-900">
          <p className="font-medium">{selectedNode.label}</p>
          {selectedNode.detail && <p className="mt-0.5 text-neutral-600 dark:text-neutral-300">{selectedNode.detail}</p>}
        </div>
      )}
    </section>
  )
}
