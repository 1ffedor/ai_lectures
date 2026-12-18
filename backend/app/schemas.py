import datetime as dt

from pydantic import BaseModel, ConfigDict, Field


class DisciplineCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""


class DisciplineUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None


class DisciplineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    description: str
    created_at: dt.datetime


class LectureCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    paper_style: str = "lined"


class LectureUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    paper_style: str | None = None


class LectureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    discipline_id: str
    title: str
    paper_style: str
    page_count: int
    created_at: dt.datetime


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


class LectureDetail(LectureOut):
    blocks: list[BlockOut] = []
