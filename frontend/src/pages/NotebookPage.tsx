import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, notebookPdfUrl } from '../lib/api'
import type { LectureDetail } from '../lib/types'
import { NotebookCanvas, type Drawing, type DrawTool, type ChatRegion } from '../components/NotebookCanvas'
import { LectureChat } from '../components/LectureChat'

const PAPERS = [
  { id: 'blank', label: 'Белая' },
  { id: 'lined', label: 'Линейка' },
  { id: 'grid', label: 'Клетка' },
]

const SAVE_DEBOUNCE = 500
const DRAW_TOOLS: { id: DrawTool; label: string }[] = [
  { id: 'select', label: 'Выбор' }, { id: 'pen', label: 'Ручка' }, { id: 'line', label: 'Линия' },
  { id: 'arrow', label: 'Стрелка' }, { id: 'rectangle', label: 'Прямоугольник' },
  { id: 'ellipse', label: 'Овал' }, { id: 'eraser', label: 'Ластик' },
]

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
  const [tool, setTool] = useState<DrawTool>('select')
  const [color, setColor] = useState('#1a1a1f')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [notice, setNotice] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const [chatRegion, setChatRegion] = useState<ChatRegion | null>(null)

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

  async function saveDrawing(drawing: Drawing) {
    if (!lectureId) return
    setSaving(true)
    try {
      const block = await api.createAnnotation(lectureId, drawing)
      setLecture((prev) => prev ? { ...prev, blocks: [...prev.blocks, block] } : prev)
      setSavedAt(Date.now())
    } catch (e) {
      setError((e as Error).message)
    } finally { setSaving(false) }
  }

  async function eraseDrawing(id: string) {
    try {
      await api.deleteBlock(id)
      setLecture((prev) => prev ? { ...prev, blocks: prev.blocks.filter((b) => b.id !== id) } : prev)
      setSelectedId(null)
      setSavedAt(Date.now())
    } catch (e) { setError((e as Error).message) }
  }

  function undoDrawing() {
    const last = lecture?.blocks.filter((b) => b.page === page && b.block_type === 'annotation').at(-1)
    if (last) void eraseDrawing(last.id)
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

  async function deduplicate() {
    if (!lectureId) return
    setSaving(true)
    setError('')
    try {
      const result = await api.deduplicate(lectureId)
      setLecture((prev) => prev ? { ...prev, blocks: result.blocks, page_count: result.page_count } : prev)
      setPage((prev) => Math.min(prev, result.page_count - 1))
      setNotice(result.changed ? `Повторы убраны: ${result.changed}. Можно отменить изменения.` : 'Совпадающих записей не найдено.')
      setSavedAt(Date.now())
    } catch (e) { setError((e as Error).message) }
    finally { setSaving(false) }
  }

  const pages = Math.max(lecture?.page_count ?? 1, 1)

  const pageBlocks = useMemo(
    () => (lecture ? lecture.blocks.filter((b) => b.page === page).length : 0),
    [lecture, page],
  )

  // keyboard shortcuts: Delete removes the selected block, Escape deselects
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { setSelectedId(null); setTool((old) => old === 'region' ? 'select' : old) }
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
    <div className="notebook-shell flex flex-col bg-neutral-200 dark:bg-neutral-950">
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
          <button onClick={deduplicate} disabled={saving} className="rounded-lg border border-neutral-200 px-2 py-1 text-xs disabled:opacity-40 dark:border-neutral-700">Убрать повторы</button>
          <Link to={`/lectures/${lecture.id}/trainers`} className="rounded-lg border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-700">Тренажёры</Link>
          <a href={notebookPdfUrl(lecture.id)} download={`${lecture.title}.pdf`} aria-disabled={saving}
            onClick={(event) => { if (saving) event.preventDefault() }} className={`rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 ${saving ? 'opacity-50' : ''}`}>Скачать PDF</a>
          <button onClick={() => { setChatOpen((open) => !open); if (chatOpen && tool === 'region') setTool('select') }} aria-expanded={chatOpen}
            className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300">AI-чат</button>
          <Link
            to={`/lectures/${lecture.id}/scan`}
            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Сканировать ещё
          </Link>
        </div>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-neutral-200 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900" aria-label="Инструменты рисования">
        {DRAW_TOOLS.map((item) => (
          <button key={item.id} type="button" aria-pressed={tool === item.id} onClick={() => { setTool(item.id); setSelectedId(null) }}
            className={`rounded-lg px-3 py-2 text-xs font-medium ${tool === item.id ? 'bg-indigo-600 text-white' : 'border border-neutral-200 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}`}>
            {item.label}
          </button>
        ))}
        <label className="flex items-center gap-2 text-xs">Цвет <input type="color" aria-label="Цвет рисования" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-9 cursor-pointer rounded border border-neutral-200" /></label>
        <label className="flex items-center gap-1 text-xs">Размер <input type="range" aria-label="Размер линии" min={1} max={20} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-20 accent-indigo-600" /> {strokeWidth}</label>
        <button onClick={undoDrawing} className="rounded-lg border border-neutral-200 px-3 py-2 text-xs dark:border-neutral-700">Отменить рисунок</button>
      </div>
      {error && <p role="alert" className="bg-red-50 px-3 py-1 text-xs text-red-600">{error}</p>}
      {notice && <p role="status" className="bg-indigo-50 px-3 py-1 text-xs text-indigo-700 dark:bg-neutral-800 dark:text-indigo-300">{notice}</p>}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1">
        <NotebookCanvas
          blocks={lecture.blocks}
          paperStyle={lecture.paper_style}
          page={page}
          pageCount={pages}
          onPageChange={setPage}
          zoom={zoom}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onMoveBlock={moveBlock}
          onResizeBlock={resizeBlock}
          tool={tool}
          color={color}
          strokeWidth={strokeWidth}
          onDraw={saveDrawing}
          onErase={eraseDrawing}
          onRegion={(region) => { setChatRegion(region); setChatOpen(true); setTool('select'); setError('') }}
          onRegionError={setError}
        />
        </div>
        <LectureChat key={lecture.id} lectureId={lecture.id} page={page} region={chatRegion} selecting={tool === 'region'} visible={chatOpen}
          onSelectRegion={() => { setTool('region'); setSelectedId(null); setError('') }}
          onClearRegion={() => setChatRegion(null)} onClose={() => { setChatOpen(false); setTool((old) => old === 'region' ? 'select' : old) }} />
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
