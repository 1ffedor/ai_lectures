export type History<T> = {
  past: T[]
  future: T[]
}

export const HISTORY_LIMIT = 50

/** Keeps only the last `limit` past states so memory stays bounded. */
export function pushHistory<T>(history: History<T>, snapshot: T, limit = HISTORY_LIMIT): History<T> {
  const past = [...history.past, snapshot]
  if (past.length > limit) past.splice(0, past.length - limit)
  return { past, future: [] }
}

/** Undo: moves the newest past state into `future` and returns it as `present`. */
export function undoHistory<T>(history: History<T>, present: T): { history: History<T>; present: T } | null {
  const previous = history.past[history.past.length - 1]
  if (previous === undefined) return null
  return {
    history: { past: history.past.slice(0, -1), future: [...history.future, present] },
    present: previous,
  }
}

/** Redo: mirrors undo using the future stack. */
export function redoHistory<T>(history: History<T>, present: T): { history: History<T>; present: T } | null {
  const next = history.future[history.future.length - 1]
  if (next === undefined) return null
  return {
    history: { past: [...history.past, present], future: history.future.slice(0, -1) },
    present: next,
  }
}
