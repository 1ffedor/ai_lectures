import type { Block } from '../lib/types'
import { SimulationHost } from './SimulationHost'
import { Button } from './ui/Button'
import type { TrainerSimulation } from '../lib/useTrainerSimulation'

type Props = {
  block: Block
  state: TrainerSimulation
  onClose: () => void
  onRetry: () => void
}

/** Floating trainer widget pinned over the board next to the region it was made from. */
export function TrainerOverlay({ block, state, onClose, onRetry }: Props) {
  const title = typeof block.meta.title === 'string' && block.meta.title ? block.meta.title : (block.semantic || 'Тренажёр')
  return (
    <div
      role="dialog"
      aria-label={`Тренажёр: ${title}`}
      data-testid="trainer-overlay"
      className="pointer-events-auto flex w-[min(92vw,620px)] flex-col overflow-hidden rounded-2xl border border-brand-border-light bg-white shadow-2xl dark:border-indigo-800 dark:bg-neutral-900"
      style={{ maxHeight: `min(78vh, ${Math.max(340, Math.round(block.h * 1.6))}px)` }}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
        <span className="rounded-full bg-brand-primary px-2 py-0.5 text-[11px] font-semibold text-white">Тренажёр</span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
        {state.status === 'generating' && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-brand-primary-hover dark:bg-indigo-950 dark:text-indigo-300" data-testid="trainer-status">
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-brand-primary" aria-hidden="true" />
            генерируется…
          </span>
        )}
        {state.status === 'ready' && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" data-testid="trainer-status">готов</span>}
        {state.status === 'error' && <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:bg-red-950/40 dark:text-red-300" data-testid="trainer-status">ошибка</span>}
        <button type="button" onClick={onClose} aria-label="Закрыть тренажёр" className="grid h-7 w-7 place-items-center rounded-lg text-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">×</button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
        {state.status === 'generating' && (
          <div className="space-y-2" aria-live="polite">
            <p className="text-neutral-600 dark:text-neutral-300">Собираем тренажёр по выделенному фрагменту… <span className="text-neutral-400">{state.stage}</span></p>
            <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-brand-primary" />
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>символов: {state.chars}</span>
              <span>Можно свернуть — генерация продолжится</span>
            </div>
          </div>
        )}
        {state.status === 'error' && (
          <div className="space-y-3">
            <p role="alert" className="text-red-600">{state.error}</p>
            <Button variant="ghost" size="sm" onClick={onRetry}>Попробовать снова</Button>
          </div>
        )}
        {state.status === 'ready' && <SimulationHost html={state.html} />}
        {state.status === 'idle' && <p className="text-neutral-500">Тренажёр не сгенерирован.</p>}
      </div>
    </div>
  )
}
