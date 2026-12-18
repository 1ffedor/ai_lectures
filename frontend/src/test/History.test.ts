import { describe, expect, it } from 'vitest'
import { pushHistory, redoHistory, undoHistory, type History } from '../lib/history'

describe('history stack', () => {
  it('undoes and redoes snapshots in order', () => {
    const empty: History<number> = { past: [], future: [] }
    let history = pushHistory(empty, 1)
    history = pushHistory(history, 2)
    const undo1 = undoHistory(history, 3)!
    expect(undo1.present).toBe(2)
    const undo2 = undoHistory(undo1.history, undo1.present)!
    expect(undo2.present).toBe(1)
    expect(undoHistory(undo2.history, undo2.present)).toBeNull()
    const redo1 = redoHistory(undo2.history, undo2.present)!
    expect(redo1.present).toBe(2)
    const redo2 = redoHistory(redo1.history, redo1.present)!
    expect(redo2.present).toBe(3)
    expect(redoHistory(redo2.history, redo2.present)).toBeNull()
  })

  it('drops the future when a new action is recorded', () => {
    let history = pushHistory<number>({ past: [], future: [] }, 1)
    const undo = undoHistory(history, 2)!
    history = pushHistory(undo.history, 1)
    expect(history.future).toEqual([])
  })

  it('bounds the past stack', () => {
    let history: History<number> = { past: [], future: [] }
    for (let i = 0; i < 10; i++) history = pushHistory(history, i, 3)
    expect(history.past).toEqual([7, 8, 9])
  })
})
