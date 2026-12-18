export type Discipline = {
  id: string
  title: string
  description: string
  created_at: string
}

export type Lecture = {
  id: string
  discipline_id: string
  title: string
  paper_style: 'blank' | 'lined' | 'grid' | string
  page_count: number
  created_at: string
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

export type LectureDetail = Lecture & { blocks: Block[] }

export type SyncAction = 'add' | 'update' | 'replace' | 'keep'

export type PlanItem = {
  action: SyncAction
  confidence?: number
  block_id?: string
  pending_token?: string
  new?: { x: number; y: number; w: number; h: number; ocr_text: string; semantic: string }
}

export type ScanPreviewResponse = {
  scan_id: string
  plan: PlanItem[]
  blocks_found: number
}
