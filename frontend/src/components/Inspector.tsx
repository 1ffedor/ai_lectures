import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Block } from '../lib/types'
import { Button } from './ui/Button'

export type InspectorTab = 'tools' | 'block' | 'chat'

type Props = {
  tabs: { id: InspectorTab; label: string }[]
  activeTab: InspectorTab
  onTabChange: (tab: InspectorTab) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  width: number
  onWidthChange: (width: number) => void
  children: ReactNode
  /** Content for the collapsed rail (icon buttons), shown on desktop when panel is closed. */
  rail?: ReactNode
}

const MIN_WIDTH = 280
const MAX_WIDTH = 560
const STORAGE_HINT = 'inspector'

/** Right-hand inspector: pinned open on wide screens, collapsible to a rail, resizable width. */
export function Inspector({ tabs, activeTab, onTabChange, open, onOpenChange, width, onWidthChange, children, rail }: Props) {
  const [dragging, setDragging] = useState(false)
  const startX = useRef(0)
  const startWidth = useRef(width)

  useEffect(() => {
    function onMove(event: PointerEvent) {
      if (!dragging) return
      const delta = startX.current - event.clientX
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth.current + delta))
      onWidthChange(next)
    }
    function onUp() {
      setDragging(false)
    }
    if (dragging) {
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging, onWidthChange])

  if (!open) {
    return (
      <aside
        aria-label="Панель инспектора"
        data-testid="inspector-rail"
        className="hidden shrink-0 flex-col items-center gap-2 border-l border-neutral-200 bg-white px-1.5 py-2 dark:border-neutral-800 dark:bg-neutral-900 lg:flex"
      >
        {rail}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onOpenChange(true)}
          aria-label="Открыть панель"
          title="Открыть панель (Ctrl+.)"
          className="h-9 w-9 !px-0"
        >
          ‹
        </Button>
      </aside>
    )
  }

  return (
    <aside
      aria-label="Панель инспектора"
      data-testid="inspector-panel"
      style={{ width: `min(100%, ${width}px)` }}
      className="flex max-h-[48dvh] w-full shrink-0 flex-col border-t border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 lg:max-h-none lg:border-l lg:border-t-0"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Изменить ширину панели"
        onPointerDown={(event) => {
          setDragging(true)
          startX.current = event.clientX
          startWidth.current = width
        }}
        className="absolute hidden h-full w-1 cursor-col-resize bg-transparent hover:bg-indigo-300 lg:block"
        style={{ marginLeft: -2 }}
      />
      <div className="flex shrink-0 items-center gap-1 border-b border-neutral-200 px-2 dark:border-neutral-800">
        <div role="tablist" aria-label="Разделы панели" className="flex flex-1 gap-0.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={activeTab === tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`rounded-t-lg px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'border-b-2 border-brand-primary text-brand-primary dark:text-indigo-300'
                  : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Свернуть панель"
          title="Свернуть панель (Ctrl+.)"
          className="grid h-8 w-8 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          ›
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  )
}

export type BlockAction = { label: string; onClick: () => void; title?: string }

export function BlockInspector({ block, onDelete, onClose, actions }: { block: Block; onDelete: () => void; onClose: () => void; actions?: BlockAction[] }) {
  return (
    <div className="space-y-3 p-4 text-sm">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Тип блока</p>
        <p className="font-medium">{block.block_type || 'handwriting'}</p>
      </div>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Распознанный текст</p>
        <p className="whitespace-pre-wrap text-neutral-700 dark:text-neutral-300">
          {block.ocr_text || block.semantic || '—'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm text-neutral-500">
        <span>Страница: {block.page + 1}</span>
        <span>Размер: {Math.round(block.w)}×{Math.round(block.h)}</span>
      </div>
      {actions && actions.length > 0 && (
        <div className="space-y-2 rounded-xl border border-brand-border-light p-3 dark:border-indigo-800">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">С выделенным фрагментом</p>
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button key={action.label} variant="ghost" size="sm" title={action.title} onClick={action.onClick}>{action.label}</Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <Button variant="danger" size="sm" onClick={onDelete}>Удалить блок</Button>
        <Button variant="ghost" size="sm" onClick={onClose}>Снять выделение</Button>
      </div>
    </div>
  )
}

/** Hook: inspector open state + width persisted in localStorage. */
export function useInspectorState() {
  const read = <T,>(key: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(`${STORAGE_HINT}:${key}`)
      return raw === null ? fallback : (JSON.parse(raw) as T)
    } catch {
      return fallback
    }
  }
  const [open, setOpen] = useState<boolean>(() => read('open', typeof window !== 'undefined' && window.innerWidth >= 1280))
  const [width, setWidth] = useState<number>(() => read('width', 360))

  useEffect(() => {
    localStorage.setItem(`${STORAGE_HINT}:open`, JSON.stringify(open))
  }, [open])
  useEffect(() => {
    localStorage.setItem(`${STORAGE_HINT}:width`, JSON.stringify(width))
  }, [width])

  return { open, setOpen, width, setWidth }
}
