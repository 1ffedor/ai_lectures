export type Discipline = {
  id: string
  title: string
  description: string
  color?: string
  created_at: string
}

export type Lecture = {
  id: string
  discipline_id: string
  title: string
  paper_style: 'blank' | 'lined' | 'grid' | string
  page_count: number
  created_at: string
  updated_at?: string
}

export type ScheduleEntry = {
  title: string
  starts_at: string
  ends_at: string
  location: string
  description: string
  subject: string
}

export type ScheduleImportResult = {
  entries: ScheduleEntry[]
  subjects: string[]
  created: Discipline[]
  existing: Discipline[]
}

export type Block = {
  id: string
  lecture_id: string
  scan_id: string | null
  page: number
  x: number
  y: number
  w: number
  h: number
  z_index: number
  png_path: string
  ocr_text: string
  semantic: string
  block_type: string
  meta: Record<string, unknown>
}

export type LectureDetail = Lecture & { blocks: Block[]; board_grow?: Record<string, { left: number; right: number; bottom: number }> }

export type SavedTrainer = {
  trainer_id: string
  lecture_id: string | null
  title: string
  source: string
  status?: 'ready' | 'generating' | 'error' | string
  created_at: string
  image_available: boolean
}

export type SimulationProgress = {
  chars: number
  stage: string
}

export type SimulationLogEvent = {
  t: number
  stage: string
  chars: number
}

export type SimulationState = {
  trainer_id: string
  status?: 'ready' | 'generating' | 'error' | string
  title: string
  html: string
  error?: string
  pending?: boolean
  // Partial HTML streamed while the model is still generating.
  draft_html?: string
  draft_chars?: number
  // Live progress (chars written so far + human readable stage) and the log.
  progress?: SimulationProgress | null
  events?: SimulationLogEvent[]
}

export type SyncAction = 'add' | 'update' | 'replace' | 'attach' | 'keep'

export type PlanNew = {
  x: number
  y: number
  w: number
  h: number
  ocr_text: string
  semantic: string
  block_type?: string
  pending_id?: string | null
  pending_token?: string
}

export type PlanItem = {
  action: SyncAction
  confidence?: number
  reason?: string
  source?: string
  needs_review?: boolean
  block_id?: string
  new_index?: number
  pending_token?: string
  new?: PlanNew
}

export type TrainerQuestion = {
  id: string
  question: string
  options: string[]
  allow_custom?: boolean
}

export type DiagramNode = {
  id: string
  label: string
  detail?: string
  group?: string
}

export type DiagramEdge = {
  from: string
  to: string
  label?: string
  style?: 'line' | 'dashed'
}

export type DiagramWidget = {
  id: string
  type: 'diagram'
  title?: string
  nodes: DiagramNode[]
  edges: DiagramEdge[]
}

export type QuizQuestion = {
  question: string
  options: string[]
  correct: number
  explanation?: string
}

export type QuizWidget = { id: string; type: 'quiz'; questions: QuizQuestion[] }
export type MatchWidget = {
  id: string
  type: 'match'
  instruction?: string
  pairs: { left: string; right: string }[]
}
export type OrderWidget = { id: string; type: 'order'; instruction?: string; items: string[] }
export type CardsWidget = {
  id: string
  type: 'cards'
  cards: { front: string; back: string }[]
}
export type TrainerWidget = DiagramWidget | QuizWidget | MatchWidget | OrderWidget | CardsWidget

export type TrainerConfig = { title: string; widgets: TrainerWidget[] }

export type TrainerAnalyzeResponse = {
  trainer_id: string
  topic: string
  summary: string
  questions: TrainerQuestion[]
  source: string
}

export type TrainerApp = {
  title: string
  description: string
  type: string
  html: string
  css: string
  javascript: string
}

export type TrainerAnswerResponse = {
  trainer_id: string
  status: string
  app: TrainerApp
  document: string
  source: string
}

export type ScanPreviewResponse = {
  scan_id: string
  plan: PlanItem[]
  blocks_found: number
  preview_url?: string
  source_url?: string
  info?: Record<string, unknown>
}
