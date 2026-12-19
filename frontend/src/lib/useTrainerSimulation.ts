import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

const POLL_MS = 1500

export type TrainerSimulation =
  | { status: 'idle' }
  | { status: 'generating'; draft: string; chars: number; stage: string }
  | { status: 'ready'; html: string; title: string }
  | { status: 'error'; error: string }

/**
 * Drives the background generation of an inline trainer block.
 *
 * `open` means the block is expanded on the board: opening starts generation (idempotent on
 * the server) and polls the simulation until the HTML app is ready. Closing only stops polling,
 * the server keeps generating and the next open picks up the ready app.
 */
export function useTrainerSimulation(trainerId: string, open: boolean) {
  const [state, setState] = useState<TrainerSimulation>({ status: 'idle' })
  const timer = useRef<number | null>(null)
  // Incremented whenever the current generation run is abandoned (closed, retried, unmounted).
  const runId = useRef(0)
  const statusRef = useRef<TrainerSimulation['status']>('idle')
  statusRef.current = state.status

  const stop = useCallback(() => {
    runId.current += 1
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
  }, [])

  const poll = useCallback(async (id: string, generation: number) => {
    try {
      const res = await api.getTrainerSimulation(id)
      if (generation !== runId.current) return
      if (res.status === 'ready' && res.html) {
        setState({ status: 'ready', html: res.html, title: res.title })
        return
      }
      if (res.status === 'error') {
        setState({ status: 'error', error: res.error || 'Не удалось создать тренажёр' })
        return
      }
      const draft = res.draft_html || ''
      setState({
        status: 'generating',
        draft,
        chars: res.progress?.chars ?? res.draft_chars ?? draft.length,
        stage: res.progress?.stage || 'Модель отвечает…',
      })
      timer.current = window.setTimeout(() => void poll(id, generation), POLL_MS)
    } catch (e) {
      if (generation !== runId.current) return
      setState({ status: 'error', error: (e as Error).message })
    }
  }, [])

  const start = useCallback(async (id: string) => {
    if (!id) return
    stop()
    const generation = runId.current
    setState({ status: 'generating', draft: '', chars: 0, stage: 'Отправляем фрагмент модели…' })
    try {
      const res = await api.startTrainerSimulation(id)
      if (generation !== runId.current) return
      if (res.status === 'ready') {
        await poll(id, generation)
        return
      }
      timer.current = window.setTimeout(() => void poll(id, generation), POLL_MS)
    } catch (e) {
      if (generation !== runId.current) return
      setState({ status: 'error', error: (e as Error).message })
    }
  }, [poll, stop])

  // A different trainer means the previous app is no longer relevant.
  useEffect(() => { setState({ status: 'idle' }) }, [trainerId])

  // Opening a block starts generation unless its app is already loaded.
  useEffect(() => {
    if (!open || !trainerId) return
    if (statusRef.current === 'ready') return
    void start(trainerId)
  }, [open, trainerId, start])

  // Leaving the board/block stops polling; the server keeps generating in the background.
  useEffect(() => {
    if (open && trainerId) return
    stop()
  }, [open, trainerId, stop])

  const retry = useCallback(() => { if (trainerId) void start(trainerId) }, [start, trainerId])

  return { state, retry }
}
