import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, notebookPdfUrl } from '../lib/api'
import type { LectureDetail } from '../lib/types'
import { NotebookCanvas, type BoardGrow, type Drawing, type DrawTool, type ChatRegion, type SelectedRegion, type ViewStyle, type ZoomMode } from '../components/NotebookCanvas'
import { LectureChat } from '../components/LectureChat'
import { TrainerOverlay } from '../components/TrainerOverlay'
import { Inspector, BlockInspector, useInspectorState, type InspectorTab } from '../components/Inspector'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { usePageTitle } from '../lib/useTheme'
import { useTrainerSimulation } from '../lib/useTrainerSimulation'
import { ArrowIcon, EllipseIcon, EraserIcon, LineIcon, PenIcon, RectangleIcon, SelectIcon } from '../components/ui/icons'
import { redoHistory, undoHistory, pushHistory, type History } from '../lib/history'

const PAPERS = [
  { id: 'blank', label: 'Белая' },
  { id: 'lined', label: 'Линейка' },
  { id: 'grid', label: 'Клетка' },
]

const SAVE_DEBOUNCE = 500
const DRAW_TOOLS: { id: DrawTool; label: string; shortcut: string }[] = [
  { id: 'select', label: 'Выбор', shortcut: 'V' }, { id: 'pen', label: 'Ручка', shortcut: 'P' }, { id: 'line', label: 'Линия', shortcut: 'L' },
  { id: 'arrow', label: 'Стрелка', shortcut: 'A' }, { id: 'rectangle', label: 'Прямоугольник', shortcut: 'R' },
  { id: 'ellipse', label: 'Овал', shortcut: 'E' }, { id: 'eraser', label: 'Ластик', shortcut: 'X' },
]

const TOOL_ICONS: Record<DrawTool, ComponentType<{ className?: string }>> = {
  select: SelectIcon, pen: PenIcon, line: LineIcon, arrow: ArrowIcon, rectangle: RectangleIcon, ellipse: EllipseIcon, eraser: EraserIcon, region: SelectIcon,
}

const TOOL_BY_KEY: Record<string, DrawTool> = { v: 'select', p: 'pen', l: 'line', a: 'arrow', r: 'rectangle', e: 'ellipse', x: 'eraser' }

const TRAINER_KINDS: { id: 'test' | 'scheme' | 'simulation'; label: string }[] = [
  { id: 'test', label: 'Тест' }, { id: 'scheme', label: 'Схема' }, { id: 'simulation', label: 'Интерактивная модель' },
]

/** Crop of the board for a text block: the block image plus a margin so handwriting stays readable. */
const BLOCK_CROP_PAD = 24

const ZOOM_MODES: { id: ZoomMode; label: string; title: string }[] = [
  { id: 'width', label: 'По ширине', title: 'Уместить по ширине' },
  { id: '100', label: '100%', title: 'Настоящий размер' },
  { id: 'fit', label: 'Лист', title: 'Уместить весь лист' },
]

const ZOOM_MIN = 0.5
const ZOOM_MAX = 2
const ZOOM_STEP = 0.1

type LectureSnapshot = { blocks: LectureDetail['blocks']; page_count: number }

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

/** Saved workspace extension of a sheet; zeroes when the sheet was never grown. */
function growForPage(board: LectureDetail['board_grow'], page: number): BoardGrow {
  const entry = board?.[String(page)]
  if (!entry) return { left: 0, right: 0, bottom: 0 }
  return { left: entry.left || 0, right: entry.right || 0, bottom: entry.bottom || 0 }
}

export function NotebookPage() {
  const { lectureId } = useParams<{ lectureId: string }>()
  const navigate = useNavigate()
  const [lecture, setLecture] = useState<LectureDetail | null>(null)
  const [zoom, setZoom] = useState(1)
  const [zoomMode, setZoomMode] = useState<ZoomMode | null>(null)
  const [viewStyle, setViewStyle] = useState<ViewStyle>(readViewStyle)
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<{ message: string; retry: () => void } | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const saveTimer = useRef<number | null>(null)
  const [tool, setTool] = useState<DrawTool>('select')
  const [color, setColor] = useState('#1a1a1f')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [chatRegion, setChatRegion] = useState<ChatRegion | null>(null)
  const [selectionRegion, setSelectionRegion] = useState<SelectedRegion | null>(null)
  const [trainerRegion, setTrainerRegion] = useState<SelectedRegion | null>(null)
  const [trainerKind, setTrainerKind] = useState<'test' | 'scheme' | 'simulation'>('test')
  const [trainerTitle, setTrainerTitle] = useState('')
  const [creatingTrainer, setCreatingTrainer] = useState(false)
  const [activeTrainerBlockId, setActiveTrainerBlockId] = useState<string | null>(null)
  const historyRef = useRef<History<LectureSnapshot>>({ past: [], future: [] })
  const [historyVersion, setHistoryVersion] = useState(0)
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
      setSelectedIds([id])
      setTab('block')
      setInspectorOpen(true)
    } else {
      setSelectedIds([])
    }
  }

  // --- unified undo/redo history for moves, annotations, deletes and trainers ---
  function snapshot(lec: LectureDetail): LectureSnapshot {
    return { blocks: lec.blocks, page_count: lec.page_count }
  }

  function record() {
    if (!lecture) return
    historyRef.current = pushHistory(historyRef.current, snapshot(lecture))
    setHistoryVersion((v) => v + 1)
  }

  function restore(entry: LectureSnapshot) {
    setLecture((prev) => (prev ? { ...prev, blocks: entry.blocks, page_count: entry.page_count } : prev))
    setSelectedId(null)
    setSelectedIds([])
  }

  async function applyRestore(previous: LectureSnapshot, restored: LectureSnapshot) {
    // Put back the exact current state (positions/sizes) via the API. Annotations and
    // trainer widgets that appear/disappear are restored locally and re-created on the server
    // only when possible; simple moves/resizes/deletes are fully reversible.
    restore(restored)
    const prevById = new Map(previous.blocks.map((b) => [b.id, b]))
    const restoredById = new Map(restored.blocks.map((b) => [b.id, b]))
    try {
      setSaving(true)
      for (const block of restored.blocks) {
        const old = prevById.get(block.id)
        if (old && (old.x !== block.x || old.y !== block.y || old.w !== block.w || old.h !== block.h)) {
          await api.updateBlock(block.id, { x: block.x, y: block.y, w: block.w, h: block.h })
        }
      }
      for (const block of previous.blocks) {
        if (!restoredById.has(block.id)) {
          await api.deleteBlock(block.id).catch(() => undefined)
        }
      }
      setSavedAt(Date.now())
    } catch (e) {
      const message = (e as Error).message
      setSaveError({ message, retry: () => void applyRestore(previous, restored) })
      toast(message, 'error')
    } finally {
      setSaving(false)
    }
  }

  function doUndo() {
    if (!lecture) return
    const result = undoHistory(historyRef.current, snapshot(lecture))
    if (!result) return
    historyRef.current = result.history
    setHistoryVersion((v) => v + 1)
    void applyRestore(snapshot(lecture), result.present)
  }

  function doRedo() {
    if (!lecture) return
    const result = redoHistory(historyRef.current, snapshot(lecture))
    if (!result) return
    historyRef.current = result.history
    setHistoryVersion((v) => v + 1)
    void applyRestore(snapshot(lecture), result.present)
  }

  const canUndo = historyRef.current.past.length > 0
  const canRedo = historyRef.current.future.length > 0
  void historyVersion

  // autosave: debounce moves/resizes to the API
  const scheduleSave = useCallback((fn: () => Promise<void>) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    setSaving(true)
    setSaveError(null)
    saveTimer.current = window.setTimeout(async () => {
      try {
        await fn()
        setSavedAt(Date.now())
      } catch (e) {
        const message = (e as Error).message
        setSaveError({ message, retry: () => scheduleSave(fn) })
        toast(message, 'error')
      } finally {
        setSaving(false)
      }
    }, SAVE_DEBOUNCE)
  }, [toast])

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
    record()
    setLecture({
      ...lecture,
      blocks: lecture.blocks.map((b) => (b.id === id ? { ...b, x, y } : b)),
    })
    scheduleSave(() => api.updateBlock(id, { x, y }).then(() => undefined))
  }

  function moveBlocks(moves: { id: string; x: number; y: number }[]) {
    if (!lecture || moves.length === 0) return
    record()
    const byId = new Map(moves.map((m) => [m.id, m]))
    setLecture({
      ...lecture,
      blocks: lecture.blocks.map((b) => {
        const m = byId.get(b.id)
        return m ? { ...b, x: m.x, y: m.y } : b
      }),
    })
    scheduleSave(() => Promise.all(moves.map((m) => api.updateBlock(m.id, { x: m.x, y: m.y }))).then(() => undefined))
  }

  function resizeBlock(id: string, w: number, h: number) {
    if (!lecture) return
    record()
    setLecture({
      ...lecture,
      blocks: lecture.blocks.map((b) => (b.id === id ? { ...b, w, h } : b)),
    })
    scheduleSave(() => api.updateBlock(id, { w, h }).then(() => undefined))
  }

  async function removeSelected() {
    if (!lecture || !selectedId) return
    const ids = selectedIds.length > 1 ? selectedIds : [selectedId]
    const existing = lecture.blocks.filter((b) => ids.includes(b.id))
    if (existing.length === 0) return
    record()
    setLecture({ ...lecture, blocks: lecture.blocks.filter((b) => !ids.includes(b.id)) })
    setSelectedId(null)
    setSelectedIds([])
    try {
      await Promise.all(existing.map((b) => api.deleteBlock(b.id)))
      setSavedAt(Date.now())
    } catch (e) {
      const message = (e as Error).message
      setSaveError({ message, retry: () => void removeSelected() })
      toast(message, 'error')
      load()
    }
  }

  async function saveDrawing(drawing: Drawing) {
    if (!lectureId) return
    record()
    setSaving(true)
    try {
      const block = await api.createAnnotation(lectureId, drawing)
      setLecture((prev) => prev ? { ...prev, blocks: [...prev.blocks, block] } : prev)
      setSavedAt(Date.now())
    } catch (e) {
      setError((e as Error).message)
      toast((e as Error).message, 'error')
    } finally { setSaving(false) }
  }

  async function eraseDrawing(id: string) {
    record()
    try {
      await api.deleteBlock(id)
      setLecture((prev) => prev ? { ...prev, blocks: prev.blocks.filter((b) => b.id !== id) } : prev)
      setSelectedId(null)
      setSavedAt(Date.now())
    } catch (e) { setError((e as Error).message); toast((e as Error).message, 'error') }
  }

  function undoDrawing() {
    const last = lecture?.blocks.filter((b) => b.page === page && b.block_type === 'annotation').at(-1)
    if (last) void eraseDrawing(last.id)
  }

  // A rectangle dragged on the board offers two actions: ask the chat about it or build
  // an inline trainer right there (idro-style: the trainer appears on the board itself).
  function handleRegion(region: SelectedRegion) {
    setSelectionRegion(region)
    setTool('select')
    setError('')
  }

  function askAboutRegion() {
    if (!selectionRegion) return
    const { page: regionPage, image, x, y, w, h } = selectionRegion
    setChatRegion({ page: regionPage, image, bounds: { x, y, w, h } })
    setSelectionRegion(null)
    setTab('chat')
    setInspectorOpen(true)
  }

  function makeTrainerFromRegion() {
    if (!selectionRegion) return
    setTrainerRegion(selectionRegion)
    setSelectionRegion(null)
    setTrainerTitle('')
    setTrainerKind('simulation')
  }

  /** Board region around a text/handwriting block, with its handwriting cropped on a white sheet. */
  async function regionAroundBlock(block: LectureDetail['blocks'][number]): Promise<SelectedRegion | null> {
    const x = Math.max(0, Math.round(block.x) - BLOCK_CROP_PAD)
    const y = Math.max(0, Math.round(block.y) - BLOCK_CROP_PAD)
    const w = Math.min(794 - x, Math.round(block.w) + BLOCK_CROP_PAD * 2)
    const h = Math.min(1123 - y, Math.round(block.h) + BLOCK_CROP_PAD * 2)
    const cw = Math.min(794, w)
    const ch = Math.min(1123, h)
    try {
      const bytes = await api.blockImage(block.id)
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = document.createElement('canvas')
      canvas.width = cw
      canvas.height = ch
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, cw, ch)
      const padX = Math.round(block.x) - x
      const padY = Math.round(block.y) - y
      ctx.drawImage(bitmap, padX, padY, Math.min(bitmap.width, cw - padX), Math.min(bitmap.height, ch - padY))
      return { page: block.page, x, y, w: cw, h: ch, image: canvas.toDataURL('image/jpeg', 0.9) }
    } catch {
      return null
    }
  }

  async function askAboutBlock(block: LectureDetail['blocks'][number]) {
    const region = (await regionAroundBlock(block)) ?? { page: block.page, x: 0, y: 0, w: 0, h: 0, image: '' }
    setChatRegion({ page: region.page, image: region.image, bounds: { x: region.x, y: region.y, w: region.w, h: region.h } })
    setTab('chat')
    setInspectorOpen(true)
  }

  async function trainerForBlock(block: LectureDetail['blocks'][number]) {
    const region = await regionAroundBlock(block)
    if (!region) {
      toast('Не удалось подготовить фрагмент для тренажёра', 'error')
      return
    }
    setTrainerRegion(region)
    setTrainerTitle(block.ocr_text || block.semantic || '')
    setTrainerKind('simulation')
  }

  async function saveBoardGrow(bounds: BoardGrow, growPage: number) {
    if (!lectureId || !lecture) return
    const next = { ...(lecture.board_grow ?? {}), [String(growPage)]: bounds }
    setLecture((prev) => (prev ? { ...prev, board_grow: next } : prev))
    try {
      await api.updateLecture(lectureId, { board_grow: next } as Record<string, unknown>)
    } catch {
      // The extension is a nicety: the drawing itself is already saved.
    }
  }

  async function createTrainerOnRegion() {
    if (!lectureId || !trainerRegion) return
    setCreatingTrainer(true)
    try {
      const block = await api.createTrainerBlock(lectureId, {
        page: trainerRegion.page, x: trainerRegion.x, y: trainerRegion.y, w: trainerRegion.w, h: trainerRegion.h,
        kind: trainerKind, title: trainerTitle.trim(), image: trainerRegion.image,
      })
      record()
      setLecture((prev) => prev ? { ...prev, blocks: [...prev.blocks, block] } : prev)
      setTrainerRegion(null)
      setPage(block.page)
      setSelectedId(block.id)
      setSelectedIds([block.id])
      // The trainer is saved to the lecture's trainers immediately (it already appears in
      // «Мои тренажёры» as «генерируется…»), then opens on the board and starts generating.
      setActiveTrainerBlockId(block.id)
      toast('Тренажёр сохранён в «Моих тренажёрах» и генерируется…', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setCreatingTrainer(false)
    }
  }

  const trainerBlock = useMemo(
    () => lecture?.blocks.find((b) => b.id === activeTrainerBlockId && b.block_type === 'trainer') ?? null,
    [lecture, activeTrainerBlockId],
  )
  const activeTrainerId = trainerBlock && typeof trainerBlock.meta.trainer_id === 'string' ? trainerBlock.meta.trainer_id : ''
  const activeTrainer = useTrainerSimulation(activeTrainerId, Boolean(trainerBlock))

  // When the generated app is ready the card should say so as well (and the saved
  // trainers list already marks it as ready), so mirror the state onto the block.
  useEffect(() => {
    const state = activeTrainer.state
    if (!trainerBlock || state.status !== 'ready') return
    const status = state.status
    const title = state.title || (typeof trainerBlock.meta.title === 'string' ? trainerBlock.meta.title : '')
    if (trainerBlock.meta.status === status && trainerBlock.meta.title === title && trainerBlock.semantic === title) return
    const blockId = trainerBlock.id
    setLecture((prev) => prev ? {
      ...prev,
      blocks: prev.blocks.map((b) => b.id === blockId ? { ...b, semantic: title, meta: { ...b.meta, title, status } } : b),
    } : prev)
  }, [trainerBlock, activeTrainer.state])

  function openTrainerBlock(block: LectureDetail['blocks'][number]) {
    if (block.block_type === 'trainer' && typeof block.meta.trainer_id === 'string' && block.meta.trainer_id) {
      setPage(block.page)
      setActiveTrainerBlockId(block.id)
    }
  }

  function openTrainerFromBlock(trainerId: string) {
    navigate(`/lectures/${lectureId}/trainers?trainer=${encodeURIComponent(trainerId)}`)
  }
  void openTrainerFromBlock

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

  function setZoomValue(next: number) {
    setZoomMode(null)
    setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, +next.toFixed(2))))
  }

  function zoomBy(direction: 1 | -1) {
    if (!lecture) return
    const current = zoomMode === 'fit' ? 1 : zoomMode === '100' ? 1 : zoom
    setZoomValue(current + direction * ZOOM_STEP)
  }

  function applyZoomMode(mode: ZoomMode) {
    setZoomMode(mode)
    setZoom(1)
  }

  function moveSelectionBy(dx: number, dy: number) {
    if (!lecture) return
    const ids = selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []
    if (ids.length === 0) return
    const moves = lecture.blocks.filter((b) => ids.includes(b.id)).map((b) => ({ id: b.id, x: Math.round(b.x + dx), y: Math.round(b.y + dy) }))
    if (moves.length === 0) return
    moveBlocks(moves)
  }

  // keyboard: tools (V/P/L/A/R/E/X/T), zoom (+/-/0), pages (PageUp/PageDown), undo/redo (Ctrl+Z / Ctrl+Shift+Z),
  // arrows move the selection, Delete removes it, Escape deselects, Ctrl+. toggles the inspector
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') {
        setSelectedId(null)
        setSelectedIds([])
        setTrainerRegion(null)
        setSelectionRegion(null)
        setTool((old) => (old === 'region' ? 'select' : old))
        return
      }
      if (mod && e.key.toLowerCase() === 'z') {
        if (typing) return
        e.preventDefault()
        if (e.shiftKey) doRedo()
        else doUndo()
        return
      }
      if (mod && e.key === '.') {
        e.preventDefault()
        setInspectorOpen(!inspectorOpen)
        return
      }
      if (mod) return
      if (typing) return
      if (e.key === 'PageDown') {
        e.preventDefault()
        setPage((p) => Math.min(pages - 1, p + 1))
        return
      }
      if (e.key === 'PageUp') {
        e.preventDefault()
        setPage((p) => Math.max(0, p - 1))
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId || selectedIds.length > 0) {
          e.preventDefault()
          removeSelected()
        }
        return
      }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1); return }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(-1); return }
      if (e.key === '0') { e.preventDefault(); applyZoomMode('100'); return }
      const toolKey = TOOL_BY_KEY[e.key.toLowerCase()]
      if (toolKey && !e.shiftKey) {
        setTool(toolKey)
        setSelectedId(null)
        setSelectedIds([])
        return
      }
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5],
      }
      const step = arrows[e.key]
      if (step && (selectedId || selectedIds.length > 0)) {
        e.preventDefault()
        moveSelectionBy(step[0] * (e.shiftKey ? 5 : 1), step[1] * (e.shiftKey ? 5 : 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedIds, lecture, inspectorOpen, zoom, zoomMode, pages])

  const pageBlocks = useMemo(
    () => (lecture ? lecture.blocks.filter((b) => b.page === page).length : 0),
    [lecture, page],
  )
  const selectedBlock = useMemo(
    () => (selectedIds.length > 1 ? null : lecture?.blocks.find((b) => b.id === selectedId) ?? null),
    [lecture, selectedId, selectedIds],
  )

  if (error && !lecture) {
    return <p className="p-6 text-sm text-red-600">{error}</p>
  }
  if (!lecture) {
    return <p className="p-6 text-sm text-neutral-500">Загрузка тетради…</p>
  }

  const toolsPanel = (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Инструменты рисования">
        {DRAW_TOOLS.map((item) => {
          const Icon = TOOL_ICONS[item.id]
          const active = tool === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              aria-label={item.label}
              title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
              onClick={() => { setTool(item.id); setSelectedId(null); setSelectedIds([]) }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                active ? 'bg-brand-primary text-white' : 'border border-neutral-200 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        Цвет
        <input type="color" aria-label="Цвет рисования" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-12 cursor-pointer rounded border border-neutral-200" />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        Размер линии <span className="text-neutral-500">{strokeWidth}px</span>
      </label>
      <input type="range" aria-label="Размер линии" min={1} max={20} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-full accent-brand-primary" />
      <p className="text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
        Горячие клавиши: V/P/L/A/R/E/X/T — инструменты, +/−/0 — масштаб, PageUp/PageDown — листы,
        стрелки — двигать выделение, Ctrl+Z / Ctrl+Shift+Z — отмена и повтор, Delete — удалить.
      </p>
      {selectedIds.length > 1 && (
        <Button variant="ghost" size="sm" onClick={removeSelected}>Удалить выбранные ({selectedIds.length})</Button>
      )}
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
          className="grid h-10 w-10 place-items-center rounded-lg text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          {item.label.slice(0, 2)}
        </button>
      ))}
    </>
  )

  return (
    <div className="notebook-shell flex flex-col bg-neutral-200 dark:bg-neutral-950">
      <header className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-white/80 px-3 py-2 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/80">
        <Link to="/" className="shrink-0 text-sm text-brand-primary hover:underline">
          ← Библиотека
        </Link>
        <span className="min-w-0 flex-1 truncate font-medium sm:flex-none">{lecture.title}</span>
        <span className="shrink-0 text-sm text-neutral-500 dark:text-neutral-400" aria-live="polite" data-testid="save-state">
          {saveError ? (
            <span className="text-red-600">
              ошибка сохранения{' '}
              <button type="button" className="underline" onClick={saveError.retry}>повторить</button>
            </span>
          ) : saving ? 'сохранение…' : savedAt ? 'сохранено' : ''}
        </span>

        {/* On phones the toolbar scrolls horizontally instead of wrapping
            into a tall block that steals canvas space. */}
        <div className="order-last flex w-full items-center gap-2 overflow-x-auto pb-0.5 lg:order-none lg:ml-auto lg:w-auto lg:flex-wrap lg:overflow-visible lg:pb-0">
          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            aria-label={inspectorOpen ? 'Скрыть панель' : 'Открыть панель инструментов'}
            className="shrink-0 rounded-lg border border-neutral-200 px-2 py-1 text-sm dark:border-neutral-700 lg:hidden"
          >
            Панель
          </button>
          <select
            value={lecture.paper_style}
            onChange={(e) => setPaper(e.target.value)}
            aria-label="Тип бумаги"
            className="shrink-0 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-800"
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
                className={`rounded-md px-2 py-1 text-sm transition-colors ${viewStyle === item.id ? 'bg-brand-primary text-white' : 'text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={doUndo}
              disabled={!canUndo}
              title="Отменить (Ctrl+Z)"
              aria-label="Отменить изменение"
              className="rounded-lg border border-neutral-200 px-2 py-1 text-sm disabled:opacity-40 dark:border-neutral-700"
            >
              ↶
            </button>
            <button
              type="button"
              onClick={doRedo}
              disabled={!canRedo}
              title="Повторить (Ctrl+Shift+Z)"
              aria-label="Повторить изменение"
              className="rounded-lg border border-neutral-200 px-2 py-1 text-sm disabled:opacity-40 dark:border-neutral-700"
            >
              ↷
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Масштаб">
            <button
              type="button"
              onClick={() => zoomBy(-1)}
              className="rounded-lg border border-neutral-200 px-2 py-1 text-sm dark:border-neutral-700"
              aria-label="Уменьшить масштаб"
            >
              −
            </button>
            <span className="w-10 text-center text-sm">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => zoomBy(1)}
              className="rounded-lg border border-neutral-200 px-2 py-1 text-sm dark:border-neutral-700"
              aria-label="Увеличить масштаб"
            >
              +
            </button>
            {ZOOM_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => applyZoomMode(mode.id)}
                aria-pressed={zoomMode === mode.id}
                title={mode.title}
                data-testid={`zoom-mode-${mode.id}`}
                className={`rounded-lg border px-2 py-1 text-sm ${zoomMode === mode.id ? 'border-brand-primary bg-brand-primary text-white' : 'border-neutral-200 dark:border-neutral-700'}`}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={undo} disabled={saving} title="Отменить последнее сканирование" className="shrink-0 whitespace-nowrap">Отменить сканирование</Button>
          <Button variant="ghost" size="sm" onClick={deduplicate} disabled={saving} className="shrink-0 whitespace-nowrap">Убрать повторы</Button>
          <Link to={`/lectures/${lecture.id}/trainers`} className="shrink-0 whitespace-nowrap rounded-lg border border-neutral-200 px-2 py-1 text-sm dark:border-neutral-700">Тренажёры</Link>
          <a href={notebookPdfUrl(lecture.id)} download={`${lecture.title}.pdf`} aria-disabled={saving}
            onClick={(event) => { if (saving) event.preventDefault() }} className={`shrink-0 whitespace-nowrap rounded-xl border border-brand-border-light px-3 py-1.5 text-sm font-semibold text-brand-primary hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 ${saving ? 'opacity-50' : ''}`}>Скачать PDF</a>
          <Link
            to={`/lectures/${lecture.id}/scan`}
            className="shrink-0 whitespace-nowrap rounded-xl bg-brand-primary px-2.5 py-1 text-sm font-medium text-white hover:bg-brand-primary-hover"
          >
            Сканировать ещё
          </Link>
        </div>
      </header>

      {error && <p role="alert" className="bg-red-50 px-3 py-1.5 text-sm text-red-600">{error}</p>}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1">
          <NotebookCanvas
            blocks={lecture.blocks}
            paperStyle={lecture.paper_style}
            page={page}
            pageCount={pages}
            onPageChange={setPage}
            zoom={zoom}
            zoomMode={zoomMode}
            onWheelZoom={zoomBy}
            viewStyle={viewStyle}
            selectedId={selectedId}
            selectedIds={selectedIds}
            onSelect={selectBlock}
            onMultiSelect={(ids) => {
              if (ids.length === 0) { setSelectedId(null); setSelectedIds([]); return }
              setSelectedIds(ids)
              setSelectedId(ids.length === 1 ? ids[0] : null)
              setTab('block')
              setInspectorOpen(true)
            }}
            onMoveBlock={moveBlock}
            onMoveBlocks={moveBlocks}
            onResizeBlock={resizeBlock}
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            onDraw={saveDrawing}
            onErase={eraseDrawing}
            onRegionError={setError}
            onTrainerRegion={handleRegion}
            inlineTrainer={trainerBlock && (
              <TrainerOverlay
                block={trainerBlock}
                state={activeTrainer.state}
                onClose={() => setActiveTrainerBlockId(null)}
                onRetry={activeTrainer.retry}
              />
            )}
            inlineTrainerPage={trainerBlock ? trainerBlock.page : page}
            initialGrow={growForPage(lecture.board_grow, page)}
            initialGrowPage={page}
            onGrowCommit={(bounds, growPage) => void saveBoardGrow(bounds, growPage)}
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
            selectedIds.length > 1 ? (
              <div className="space-y-3 p-4 text-sm">
                <p className="text-neutral-600 dark:text-neutral-300">Выбрано блоков: {selectedIds.length}</p>
                <p className="text-xs text-neutral-500">Перетащите один из них, чтобы сдвинуть группу, или перемещайте стрелками.</p>
                <Button variant="danger" size="sm" onClick={removeSelected}>Удалить выбранные</Button>
              </div>
            ) : selectedBlock
              ? <BlockInspector
                  block={selectedBlock}
                  onDelete={removeSelected}
                  onClose={() => selectBlock(null)}
                  actions={selectedBlock.block_type === 'trainer'
                    ? [
                        { label: activeTrainerBlockId === selectedBlock.id ? 'Закрыть тренажёр' : 'Открыть тренажёр', onClick: () => (activeTrainerBlockId === selectedBlock.id ? setActiveTrainerBlockId(null) : openTrainerBlock(selectedBlock)) },
                        { label: 'Вопрос по фрагменту', onClick: () => void askAboutBlock(selectedBlock) },
                      ]
                    : selectedBlock.block_type === 'annotation'
                      ? []
                      : [
                          { label: 'Задать вопрос', title: 'Спросить AI-чат об этом блоке', onClick: () => void askAboutBlock(selectedBlock) },
                          { label: 'Сделать тренажёр', title: 'Создать тренажёр прямо на доске по этому блоку', onClick: () => void trainerForBlock(selectedBlock) },
                        ]}
                />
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

      {selectionRegion && !trainerRegion && (
        <div
          role="dialog"
          aria-label="Действия с выделенным фрагментом"
          data-testid="selection-actions"
          className="absolute left-1/2 top-16 z-30 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-brand-border-light bg-white px-3 py-2 shadow-xl dark:border-indigo-800 dark:bg-neutral-900"
        >
          <span className="text-xs text-neutral-500">Фрагмент · лист {selectionRegion.page + 1} · {selectionRegion.w}×{selectionRegion.h}</span>
          <Button variant="primary" size="sm" onClick={askAboutRegion}>Задать вопрос</Button>
          <Button variant="ghost" size="sm" onClick={makeTrainerFromRegion}>Сделать тренажёр</Button>
          <button type="button" onClick={() => setSelectionRegion(null)} aria-label="Снять выделение" className="grid h-7 w-7 place-items-center rounded-lg text-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">×</button>
        </div>
      )}

      <Modal
        open={Boolean(trainerRegion)}
        title="Тренажёр по фрагменту"
        onClose={() => setTrainerRegion(null)}
        footer={(
          <>
            <Button variant="ghost" size="sm" onClick={() => setTrainerRegion(null)}>Отмена</Button>
            <Button variant="primary" size="sm" disabled={creatingTrainer} onClick={createTrainerOnRegion}>
              {creatingTrainer ? 'Создаём…' : 'Создать тренажёр'}
            </Button>
          </>
        )}
      >
        <div className="space-y-3">
          {trainerRegion && (
            <div className="flex items-center gap-3 rounded-xl border border-brand-border-light p-2 dark:border-indigo-800">
              <img src={trainerRegion.image} alt="Фрагмент для тренажёра" className="h-16 w-24 rounded-lg bg-white object-contain" />
              <span className="text-xs text-neutral-500">
                Фрагмент: лист {trainerRegion.page + 1}, {trainerRegion.w}×{trainerRegion.h} px.<br />
                Тренажёр появится прямо на доске рядом с этим местом.
              </span>
            </div>
          )}
          <label className="block text-xs font-medium">
            Название
            <input
              value={trainerTitle}
              onChange={(e) => setTrainerTitle(e.target.value)}
              placeholder="Например, Законы Ньютона"
              className="mt-1 w-full rounded-lg border border-neutral-200 px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
          <div role="group" aria-label="Тип тренажёра" className="flex flex-wrap gap-1.5">
            {TRAINER_KINDS.map((kind) => (
              <button
                key={kind.id}
                type="button"
                aria-pressed={trainerKind === kind.id}
                onClick={() => setTrainerKind(kind.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${trainerKind === kind.id ? 'bg-brand-primary text-white' : 'border border-neutral-200 dark:border-neutral-700'}`}
              >
                {kind.label}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      <footer className="safe-bottom flex items-center justify-center gap-2 bg-white/80 px-3 py-2 text-sm shadow backdrop-blur dark:bg-neutral-900/80 sm:gap-3">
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
