import type { SimulationLogEvent } from '../lib/types'

/**
 * Side panel with the live log of a trainer generation: current stage, chars
 * streamed so far and the stage history (when each phase started).
 */
export function GenerationLog({
  events,
  chars,
  stage,
  active = true,
}: {
  events: SimulationLogEvent[]
  chars: number
  stage?: string
  active?: boolean
}) {
  const current = stage || events[events.length - 1]?.stage || (active ? 'Ожидаем ответ модели…' : 'Готово')
  return (
    <aside
      data-testid="generation-log"
      aria-live="polite"
      className="h-fit rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="mb-3 flex items-center gap-2">
        {active && <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-brand-primary" aria-hidden="true" />}
        <h2 className="font-semibold">Журнал генерации</h2>
      </div>
      <p className="mb-3 rounded-lg bg-white px-3 py-2 text-neutral-700 dark:bg-neutral-950 dark:text-neutral-200">
        {current}
        <span className="block text-xs text-neutral-500">
          Получено символов: <b data-testid="generation-chars">{(chars || 0).toLocaleString('ru-RU')}</b>
        </span>
      </p>
      <ol className="space-y-1.5 font-mono text-xs text-neutral-600 dark:text-neutral-300">
        {events.map((event, i) => (
          <li key={i} className="flex gap-2">
            <span className="shrink-0 text-neutral-400">+{Number(event.t).toFixed(1)} с</span>
            <span className="min-w-0 break-words">{event.stage}</span>
            <span className="ml-auto shrink-0 text-neutral-400">{Number(event.chars).toLocaleString('ru-RU')}</span>
          </li>
        ))}
      </ol>
    </aside>
  )
}
