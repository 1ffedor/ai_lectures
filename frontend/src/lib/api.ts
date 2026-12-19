import type {
  Block,
  Discipline,
  Lecture,
  LectureDetail,
  PlanItem,
  ScanPreviewResponse,
  TrainerAnalyzeResponse,
  TrainerAnswerResponse,
  TrainerApp,
  SavedTrainer,
  SimulationState,
  ScheduleImportResult,
} from './types'

const BASE = '/api'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: init?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    let detail: unknown = res.statusText
    try {
      const data = await res.json()
      detail = data.detail ?? detail
    } catch {
      /* ignore */
    }
    // FastAPI validation errors come back as a list of objects — unwrap them into a readable message.
    if (Array.isArray(detail)) {
      detail = detail
        .map((item) => (item && typeof item === 'object' && 'msg' in item ? String((item as { msg: unknown }).msg) : String(item)))
        .join('; ') || 'Проверьте введённые данные'
    } else if (detail && typeof detail === 'object') {
      detail = 'Ошибка запроса'
    }
    throw new Error(String(detail))
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export const api = {
  // Disciplines
  listDisciplines: () => req<Discipline[]>('/disciplines'),
  createDiscipline: (title: string, description = '') =>
    req<Discipline>('/disciplines', {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    }),
  deleteDiscipline: (id: string) => req<void>(`/disciplines/${id}`, { method: 'DELETE' }),

  // Lectures
  listLectures: (disciplineId: string) =>
    req<Lecture[]>(`/disciplines/${disciplineId}/lectures`),
  createLecture: (disciplineId: string, title: string, paperStyle = 'lined') =>
    req<Lecture>(`/disciplines/${disciplineId}/lectures`, {
      method: 'POST',
      body: JSON.stringify({ title, paper_style: paperStyle }),
    }),
  deleteLecture: (id: string) => req<void>(`/lectures/${id}`, { method: 'DELETE' }),

  // Notebook
  getLecture: (id: string) => req<LectureDetail>(`/lectures/${id}`),
  askLecture: (id: string, payload: { question: string; page: number; history: { role: 'user' | 'assistant'; content: string }[]; image?: string }) =>
    req<{ answer: string; model: string }>(`/lectures/${id}/chat`, { method: 'POST', body: JSON.stringify(payload) }),
  updateLecture: (id: string, patch: { title?: string; paper_style?: string; page_count?: number }) =>
    req<Lecture>(`/lectures/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  // Scanning & sync
  previewScan: (lectureId: string, file: File, opts?: { rotation?: number }) => {
    const fd = new FormData()
    fd.append('file', file)
    if (opts?.rotation) fd.append('rotation', String(opts.rotation))
    return req<ScanPreviewResponse>(`/lectures/${lectureId}/scan/preview`, {
      method: 'POST',
      body: fd,
    })
  },
  applyPlan: (lectureId: string, scanId: string, plan: PlanItem[]) =>
    req<{ applied: number; blocks: Block[] }>(`/lectures/${lectureId}/scan/apply`, {
      method: 'POST',
      body: JSON.stringify({ scan_id: scanId, plan }),
    }),
  undo: (lectureId: string) =>
    req<{ reverted: number; page_count?: number; blocks: Block[] }>(`/lectures/${lectureId}/undo`, {
      method: 'POST',
    }),
  deduplicate: (lectureId: string) => req<{ changed: number; page_count: number; blocks: Block[] }>(`/lectures/${lectureId}/deduplicate`, { method: 'POST' }),

  // Trainer
  simulateTrainer: (file: File, lectureId?: string) => {
    const fd = new FormData()
    fd.append('file', file)
    if (lectureId) fd.append('lecture_id', lectureId)
    return req<SimulationState>('/trainer/simulate', { method: 'POST', body: fd })
  },
  getSimulation: (id: string) => req<SimulationState>(`/trainer/${id}/simulation`),
  listSavedTrainers: (lectureId?: string) => req<SavedTrainer[]>(`/trainer/saved${lectureId ? '?lecture_id=' + encodeURIComponent(lectureId) : ''}`),
  deleteTrainer: (id: string) => req<void>(`/trainer/${id}`, { method: 'DELETE' }),
  analyzeTrainer: (file: File, lectureId?: string, model?: string) => {
    const fd = new FormData()
    fd.append('file', file)
    if (lectureId) fd.append('lecture_id', lectureId)
    if (model) fd.append('model', model)
    return req<TrainerAnalyzeResponse>('/trainer/analyze', { method: 'POST', body: fd })
  },
  answerTrainer: (trainerId: string, answers: Record<string, string>, model?: string) =>
    req<TrainerAnswerResponse>(`/trainer/${trainerId}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answers, model }),
    }),
  trainerModels: () =>
    req<{ models: string[]; default: string; tokenwave?: boolean }>('/trainer/models'),
  getTrainer: (trainerId: string) =>
    req<{ trainer_id: string; status: string; app: TrainerApp; document: string; topic: string }>(
      `/trainer/${trainerId}`,
    ),
  saveAttempt: (trainerId: string, score: number, total: number) =>
    req<{ id: string; score: number; total: number }>(`/trainer/${trainerId}/attempt`, {
      method: 'POST',
      body: JSON.stringify({ score, total }),
    }),

  // Schedule
  importScheduleFromUrl: (url: string, createSubjects = true) =>
    req<ScheduleImportResult>('/schedule/import', {
      method: 'POST',
      body: JSON.stringify({ url, create_subjects: createSubjects }),
    }),
  importScheduleFromText: (text: string, createSubjects = true) =>
    req<ScheduleImportResult>('/schedule/import', {
      method: 'POST',
      body: JSON.stringify({ text, create_subjects: createSubjects }),
    }),
  importScheduleFile: (file: File, createSubjects = true) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<ScheduleImportResult>('/schedule/upload?create_subjects=' + createSubjects, {
      method: 'POST',
      body: fd,
    })
  },

  // Blocks
  createAnnotation: (lectureId: string, annotation: { page: number; tool: string; color: string; width: number; points: number[] }) =>
    req<Block>(`/lectures/${lectureId}/annotations`, { method: 'POST', body: JSON.stringify(annotation) }),
  createTrainerBlock: (
    lectureId: string,
    payload: { page: number; x: number; y: number; w: number; h: number; trainer_id?: string | null; title?: string; kind?: 'test' | 'scheme' | 'simulation'; image?: string },
  ) => req<Block>(`/lectures/${lectureId}/trainer-blocks`, { method: 'POST', body: JSON.stringify(payload) }),
  updateBlock: (blockId: string, patch: Record<string, unknown>) =>
    req<Block>(`/blocks/${blockId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteBlock: (blockId: string) => req<void>(`/blocks/${blockId}`, { method: 'DELETE' }),

  // Trainers embedded into the board
  startTrainerSimulation: (trainerId: string) =>
    req<SimulationState>(`/trainer/${trainerId}/simulate`, { method: 'POST' }),
  getTrainerSimulation: (trainerId: string) =>
    req<SimulationState>(`/trainer/${trainerId}/simulation`),
  /** Raw PNG of a handwriting/scan block, used to crop the block for a trainer or a question. */
  blockImage: async (blockId: string) => {
    const res = await fetch(`${BASE}/blocks/${blockId}/image`)
    if (!res.ok) throw new Error(res.statusText)
    return new Uint8Array(await res.arrayBuffer())
  },
}

export const blockFileUrl = (pngPath: string) =>
  `${BASE}/files/blocks/${pngPath.split('/').pop()}`

export const trainerImageUrl = (id: string) => `${BASE}/files/trainers/${id}/image`
export const notebookPdfUrl = (id: string) => `${BASE}/lectures/${id}/pdf`

export const scanPreviewUrl = (scanId: string) => `${BASE}/files/scans/${scanId}/processed`
export const scanSourceUrl = (scanId: string) => `${BASE}/files/scans/${scanId}/source`
