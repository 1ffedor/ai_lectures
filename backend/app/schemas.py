import datetime as dt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DisciplineCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    color: str = "indigo"


class DisciplineUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    color: str | None = None


class DisciplineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    description: str
    color: str
    created_at: dt.datetime


class LectureCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    paper_style: str = "lined"


class LectureUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    paper_style: str | None = None
    page_count: int | None = Field(default=None, ge=1, le=200)
    # Per-sheet workspace extension: {"0": {"left": 80, "right": 0, "bottom": 0}}
    board_grow: dict[str, dict[str, float]] | None = None


class LectureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    discipline_id: str
    title: str
    paper_style: str
    page_count: int
    created_at: dt.datetime
    updated_at: dt.datetime


class BlockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    lecture_id: str
    scan_id: str | None
    page: int
    x: float
    y: float
    w: float
    h: float
    z_index: int
    png_path: str
    ocr_text: str
    semantic: str
    block_type: str
    meta: dict


class BlockUpdate(BaseModel):
    page: int | None = None
    x: float | None = None
    y: float | None = None
    w: float | None = None
    h: float | None = None
    z_index: int | None = None
    semantic: str | None = None
    ocr_text: str | None = None


class AnnotationCreate(BaseModel):
    page: int = Field(ge=0, le=199)
    tool: Literal['pen', 'line', 'arrow', 'rectangle', 'ellipse']
    color: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    width: float = Field(ge=1, le=30)
    points: list[float] = Field(min_length=4, max_length=20000)


class TrainerBlockCreate(BaseModel):
    page: int = Field(ge=0, le=199)
    x: float = Field(ge=0, le=794)
    y: float = Field(ge=0, le=1123)
    w: float = Field(ge=16, le=794)
    h: float = Field(ge=16, le=1123)
    trainer_id: str | None = None
    title: str = Field(default='', max_length=120)
    kind: Literal['test', 'scheme', 'simulation'] = 'test'
    image: str | None = Field(default=None, max_length=2500000)


class ChatTurn(BaseModel):
    role: Literal['user', 'assistant']
    content: str = Field(min_length=1, max_length=6000)


class LectureChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=3000)
    page: int = Field(default=0, ge=0, le=199)
    history: list[ChatTurn] = Field(default_factory=list, max_length=8)
    image: str | None = Field(default=None, max_length=2500000)


class LectureDetail(LectureOut):
    blocks: list[BlockOut] = []
    board_grow: dict[str, dict[str, float]] = {}


class ScheduleImportRequest(BaseModel):
    url: str | None = None
    text: str | None = None
    filename: str = "schedule.csv"
    create_subjects: bool = True


class ScheduleImportResult(BaseModel):
    entries: list[dict] = []
    subjects: list[str] = []
    created: list[DisciplineOut] = []
    existing: list[DisciplineOut] = []


class ScanInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    status: str
    source_path: str
    processed_path: str
    rotation: int
    created_at: dt.datetime
    info: dict = {}
