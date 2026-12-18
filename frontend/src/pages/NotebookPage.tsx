import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, notebookPdfUrl } from '../lib/api'
import type { LectureDetail } from '../lib/types'
import { NotebookCanvas, type Drawing, type DrawTool, type ChatRegion, type ViewStyle } from '../components/NotebookCanvas'
import { LectureChat } from '../components/LectureChat'
import { Inspector, BlockInspector, useInspectorState, type InspectorTab } from '../components/Inspector'
import { Button } from '../components/ui/Button'
import { useToast } from '../components/ui/Toast'
import { usePageTitle } from '../lib/useTheme'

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

const INSPECTOR_TABS: { id: InspectorTab; label: string }[] = [
  { id: 'tools', label: 'Инструменты' },
  { id: 'block', label: 'Блок' },
  { id: 'chat', label: 'AI-чат' },
]

const VIEW_STYLES: { id: ViewStyle; label: string; title: string }[] = [
  { id: 'handwriting', label: 'Рукопись', title: 'Показывать оригинальный почерк' },
  { id: 'text', label: 'Текст', title: 'Показывать распознанный текст' },
  { id: 'mixed', label: 'Смешанный', title: 'Текст — текстом, рисунки — как есть' },
]

const VIEW_STYLE_KEY = 'notebook-view-style'

function readViewStyle(): ViewStyle {
  const raw = localStorage.getItem(VIEW_STYLE_KEY)
  return raw === 'text' || raw === 'mixed' || raw === 'handwriting' ? raw : 'handwriting'
}

export function NotebookPage() {
  const { lectureId } = useParams<{ lectureId: string }>()
  const [lecture, setLecture] = useState<LectureDetail | null>(null)
  const [zoom, setZoom] = useState(1)
  const [viewStyle, setViewStyle] = useState<ViewStyle>(readViewStyle)
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const saveTimer = useRef<number | null>(null)
  const [tool, setTool] = useState<DrawTool>('select')
  const [color, setColor] = useState('#1a1a1f')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [chatRegion, setChatRegion] = useState<ChatRegion | null>(null)
  const { open: inspectorOpen, setOpen: setInspectorOpen, width: inspectorWidth, setWidth: setInspectorWidth } = useInspectorState()
  const [tab, setTab] = useState<InspectorTab>('tools')
  const toast = useToast()
  usePageTitle(lecture?.title)

  function changeViewStyle(next: ViewStyle) {
    setViewStyle(next)
    localStorage.setItem(VIEW_STYLE_KEY, next)
  }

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

  // Selecting a block opens the inspector on the Block tab.
  function selectBlock(id: string | null) {
    setSelectedId(id)
    if (id) {
      setTab('block')
      setInspectorOpen(true)
    }
  }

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
      toast('Последнее сканирование отменено')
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
      toast(result.changed ? `Повторы убраны: ${result.changed}. Можно отменить изменения.` : 'Совпадающих записей не найдено.', result.changed ? 'success' : 'info')
      setSavedAt(Date.now())
    } catch (e) { setError((e as Error).message) }
    finally { setSaving(false) }
  }

  const pages = Math.max(lecture?.page_count ?? 1, 1)

  const pageBlocks = useMemo(
    () => (lecture ? lecture.blocks.filter((b) => b.page === page).length : 0),
    [lecture, page],
  )
  const selectedBlock = useMemo(
    () => lecture?.blocks.find((b) => b.id === selectedId) ?? null,
    [lecture, selectedId],
  )

  // keyboard: Delete removes the selected block, Escape deselects, Ctrl+. toggles the inspector
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { setSelectedId(null); setTool((old) => old === 'region' ? 'select' : old) }
      if ((e.ctrlKey || e.metaKey) && e.key === '.') {
        e.preventDefault()
        setInspectorOpen(!inspectorOpen)
      }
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
  }, [selectedId, lecture, inspectorOpen])

  if (error && !lecture) {
    return <p className="p-6 text-sm text-red-600">{error}</p>
  }
  if (!lecture) {
    return <p className="p-6 text-sm text-neutral-500">Загрузка тетради…</p>
  }

  const toolsPanel = (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex flex-wrap gap-1.5">
        {DRAW_TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tool === item.id}
            onClick={() => { setTool(item.id); setSelectedId(null) }}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              tool === item.id ? 'bg-indigo-600 text-white' : 'border border-neutral-200 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="flex items-center justify-between gap-2 text-xs">
        Цвет
        <input type="color" aria-label="Цвет рисования" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-12 cursor-pointer rounded border border-neutral-200" />
      </label>
      <label className="flex items-center justify-between gap-2 text-xs">
        Размер линии <span className="text-neutral-500">{strokeWidth}px</span>
      </label>
      <input type="range" aria-label="Размер линии" min={1} max={20} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-full accent-indigo-600" />
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" onClick={undoDrawing}>Отменить рисунок</Button>
      </div>
    </div>
  )

  const rail = (
    <>
      {INSPECTOR_TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          title={item.label}
          onClick={() => { setTab(item.id); setInspectorOpen(true) }}
          className="grid h-9 w-9 place-items-center rounded-lg text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          {item.label.slice(0, 2)}
        </button>
      ))}
    </>
  )

  return (
    <div className="notebook-shell flex flex-col bg-neutral-200 dark:bg-neutral-950">
      <header className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-white/80 px-3 py-2 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/80">
        <Link to="/" className="shrink-0 text-sm text-indigo-600 hover:underline">
          ← Библиотека
        </Link>
        <span className="min-w-0 flex-1 truncate font-medium sm:flex-none">{lecture.title}</span>
        <span className="shrink-0 text-xs text-neutral-400" aria-live="polite">
          {saving ? 'сохранение…' : savedAt ? 'сохранено' : ''}
        </span>

        {/* On phones the toolbar scrolls horizontally instead of wrapping
            into a tall block that steals canvas space. */}
        <div className="order-last flex w-full items-center gap-2 overflow-x-auto pb-0.5 lg:order-none lg:ml-auto lg:w-auto lg:flex-wrap lg:overflow-visible lg:pb-0">
          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            aria-label={inspectorOpen ? 'Скрыть панель' : 'Открыть панель инструментов'}
            className="shrink-0 rounded-lg border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-700 lg:hidden"
          >
            Панель
          </button>
          <select
            value={lecture.paper_style}
            onChange={(e) => setPaper(e.target.value)}
            aria-label="Тип бумаги"
            className="shrink-0 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          >
            {PAPERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-700" role="group" aria-label="Стиль отображения конспекта">
            {VIEW_STYLES.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.title}
                aria-pressed={viewStyle === item.id}
                onClick={() => changeViewStyle(item.id)}
                data-testid={`view-style-${item.id}`}
                className={`rounded-md px-2 py-1 text-xs transition-colors ${viewStyle === item.id ? 'bg-indigo-600 text-white' : 'text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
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
          </div>
          <Button variant="ghost" size="sm" onClick={undo} disabled={saving} title="Отменить последнее сканирование" className="shrink-0 whitespace-nowrap">Отменить сканирование</Button>
          <Button variant="ghost" size="sm" onClick={deduplicate} disabled={saving} className="shrink-0 whitespace-nowrap">Убрать повторы</Button>
          <Link to={`/lectures/${lecture.id}/trainers`} className="shrink-0 whitespace-nowrap rounded-lg border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-700">Тренажёры</Link>
          <a href={notebookPdfUrl(lecture.id)} download={`${lecture.title}.pdf`} aria-disabled={saving}
            onClick={(event) => { if (saving) event.preventDefault() }} className={`shrink-0 whitespace-nowrap rounded-xl border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 ${saving ? 'opacity-50' : ''}`}>Скачать PDF</a>
          <Link
            to={`/lectures/${lecture.id}/scan`}
            className="shrink-0 whitespace-nowrap rounded-xl bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Сканировать ещё
          </Link>
        </div>
      </header>

      {error && <p role="alert" className="bg-red-50 px-3 py-1 text-xs text-red-600">{error}</p>}

      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1">
          <NotebookCanvas
            blocks={lecture.blocks}
            paperStyle={lecture.paper_style}
            page={page}
            pageCount={pages}
            onPageChange={setPage}
            zoom={zoom}
            viewStyle={viewStyle}
            selectedId={selectedId}
            onSelect={selectBlock}
            onMoveBlock={moveBlock}
            onResizeBlock={resizeBlock}
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            onDraw={saveDrawing}
            onErase={eraseDrawing}
            onRegion={(region) => { setChatRegion(region); setTab('chat'); setInspectorOpen(true); setTool('select'); setError('') }}
            onRegionError={setError}
          />
        </div>
        <Inspector
          tabs={INSPECTOR_TABS}
          activeTab={tab}
          onTabChange={setTab}
          open={inspectorOpen}
          onOpenChange={setInspectorOpen}
          width={inspectorWidth}
          onWidthChange={setInspectorWidth}
          rail={rail}
        >
          {tab === 'tools' && toolsPanel}
          {tab === 'block' && (
            selectedBlock
              ? <BlockInspector block={selectedBlock} onDelete={removeSelected} onClose={() => setSelectedId(null)} />
              : <div className="p-4 text-sm text-neutral-500">Выберите блок на листе, чтобы увидеть его свойства.</div>
          )}
          {tab === 'chat' && (
            <LectureChat
              key={lecture.id}
              lectureId={lecture.id}
              page={page}
              region={chatRegion}
              selecting={tool === 'region'}
              visible
              onSelectRegion={() => { setTool('region'); setSelectedId(null); setError('') }}
              onClearRegion={() => setChatRegion(null)}
              onClose={() => setInspectorOpen(false)}
            />
          )}
        </Inspector>
      </div>

      <footer className="safe-bottom flex items-center justify-center gap-2 bg-white/80 px-3 py-2 text-xs shadow backdrop-blur dark:bg-neutral-900/80 sm:gap-3">
        <button
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          disabled={page === 0}
          className="rounded px-3 py-2 disabled:opacity-30 sm:px-2 sm:py-1"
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
          className="rounded px-3 py-2 disabled:opacity-30 sm:px-2 sm:py-1"
        >
          →
        </button>
        <button
          onClick={addPage}
          className="rounded border border-neutral-200 px-2 py-2 text-neutral-600 hover:border-indigo-400 dark:border-neutral-700 dark:text-neutral-300 sm:py-1"
        >
          + страница
        </button>
      </footer>
    </div>
  )
}
