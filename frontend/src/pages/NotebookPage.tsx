import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { LectureDetail } from '../lib/types'
import { NotebookCanvas } from '../components/NotebookCanvas'

const PAPERS = [
  { id: 'blank', label: 'Белая' },
  { id: 'lined', label: 'Линейка' },
  { id: 'grid', label: 'Клетка' },
]

const SAVE_DEBOUNCE = 500

export function NotebookPage() {
  const { lectureId } = useParams<{ lectureId: string }>()
  const [lecture, setLecture] = useState<LectureDetail | null>(null)
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const saveTimer = useRef<number | null>(null)

  async function load() {
    if (!lectureId) return
    try {
      setLecture(await api.getLecture(lectureId))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lectureId])

  // autosave: debounce moves/resizes to the API
  const scheduleSave = useCallback((fn: () => Promise<void>) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    setSaving(true)
    saveTimer.current = window.setTimeout(async () => {
      try {
        await fn()
        setSavedAt(Date.now())
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setSaving(false)
      }
    }, SAVE_DEBOUNCE)
  }, [])

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  async function setPaper(style: string) {
    if (!lectureId || !lecture) return
    setSaving(true)
    try {
      const updated = await api.updateLecture(lectureId, { paper_style: style })
      setLecture({ ...lecture, paper_style: updated.paper_style })
      setSavedAt(Date.now())
    } finally {
      setSaving(false)
    }
  }

  function moveBlock(id: string, x: number, y: number) {
    if (!lecture) return
    setLecture({
      ...lecture,
      blocks: lecture.blocks.map((b) => (b.id === id ? { ...b, x, y } : b)),
    })
    scheduleSave(() => api.updateBlock(id, { x, y }).then(() => undefined))
  }

  function resizeBlock(id: string, w: number, h: number) {
    if (!lecture) return
    setLecture({
      ...lecture,
      blocks: lecture.blocks.map((b) => (b.id === id ? { ...b, w, h } : b)),
    })
    scheduleSave(() => api.updateBlock(id, { w, h }).then(() => undefined))
  }

  async function removeSelected() {
    if (!lecture || !selectedId) return
    const block = lecture.blocks.find((b) => b.id === selectedId)
    if (!block) return
    setLecture({ ...lecture, blocks: lecture.blocks.filter((b) => b.id !== selectedId) })
    setSelectedId(null)
    try {
      await api.deleteBlock(selectedId)
    } catch (e) {
      setError((e as Error).message)
      load()
    }
  }

  async function undo() {
    if (!lectureId) return
    setSaving(true)
    try {
      const res = await api.undo(lectureId)
      setLecture((prev) =>
        prev
          ? { ...prev, blocks: res.blocks, page_count: res.page_count ?? prev.page_count }
          : prev,
      )
      setSelectedId(null)
      setSavedAt(Date.now())
    } finally {
      setSaving(false)
    }
  }

  async function addPage() {
    if (!lectureId || !lecture) return
    const next = Math.max(lecture.page_count, 1) + 1
    const updated = await api.updateLecture(lectureId, { page_count: next })
    setLecture({ ...lecture, page_count: updated.page_count })
    setPage(next - 1)
  }

  const pages = Math.max(lecture?.page_count ?? 1, 1)

  const pageBlocks = useMemo(
    () => (lecture ? lecture.blocks.filter((b) => b.page === page).length : 0),
    [lecture, page],
  )

  // keyboard shortcuts: Delete removes the selected block, Escape deselects
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSelectedId(null)
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        const target = e.target as HTMLElement
        if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return
        e.preventDefault()
        removeSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, lecture])

  if (error && !lecture) {
    return <p className="p-6 text-sm text-red-600">{error}</p>
  }
  if (!lecture) {
    return <p className="p-6 text-sm text-neutral-500">Загрузка тетради…</p>
  }

  return (
    <div className="flex h-screen flex-col bg-neutral-200 dark:bg-neutral-950">
      <header className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-white/80 px-3 py-2 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/80">
        <Link to="/" className="text-sm text-indigo-600 hover:underline">
          ← Библиотека
        </Link>
        <span className="mx-2 font-medium">{lecture.title}</span>
        <span className="text-xs text-neutral-400">
          {saving ? 'сохранение…' : savedAt ? 'сохранено' : ''}
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            value={lecture.paper_style}
            onChange={(e) => setPaper(e.target.value)}
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          >
            {PAPERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
            className="rounded-lg border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-700"
            aria-label="Уменьшить масштаб"
          >
            −
          </button>
          <span className="w-10 text-center text-xs">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))}
            className="rounded-lg border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-700"
            aria-label="Увеличить масштаб"
          >
            +
          </button>
          {selectedId && (
            <button
              onClick={removeSelected}
              className="rounded-lg border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
            >
              Удалить блок
            </button>
          )}
          <button
            onClick={undo}
            disabled={saving}
            className="rounded-lg border border-neutral-200 px-2 py-1 text-xs disabled:opacity-40 dark:border-neutral-700"
          >
            Отменить сканирование
          </button>
          <Link
            to={`/lectures/${lecture.id}/scan`}
            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Сканировать ещё
          </Link>
        </div>
      </header>

      <div className="min-h-0 flex-1">
        <NotebookCanvas
          blocks={lecture.blocks}
          paperStyle={lecture.paper_style}
          page={page}
          zoom={zoom}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onMoveBlock={moveBlock}
          onResizeBlock={resizeBlock}
        />
      </div>

      <footer className="flex items-center justify-center gap-3 bg-white/80 px-3 py-2 text-xs shadow backdrop-blur dark:bg-neutral-900/80">
        <button
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          disabled={page === 0}
          className="rounded px-2 py-1 disabled:opacity-30"
        >
          ←
        </button>
        <span>
          Стр. {page + 1} / {pages}
          <span className="ml-2 text-neutral-400">блоков: {pageBlocks}</span>
        </span>
        <button
          onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
          disabled={page >= pages - 1}
          className="rounded px-2 py-1 disabled:opacity-30"
        >
          →
        </button>
        <button
          onClick={addPage}
          className="rounded border border-neutral-200 px-2 py-1 text-neutral-600 hover:border-indigo-400 dark:border-neutral-700 dark:text-neutral-300"
        >
          + страница
        </button>
      </footer>
    </div>
  )
}
