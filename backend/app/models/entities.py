import datetime as dt
import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def _uuid() -> str:
    return uuid.uuid4().hex


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


class TimestampMixin:
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class Discipline(Base, TimestampMixin):
    __tablename__ = "disciplines"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    color: Mapped[str] = mapped_column(String(16), default="indigo")

    lectures: Mapped[list["Lecture"]] = relationship(
        back_populates="discipline", cascade="all, delete-orphan"
    )


class Lecture(Base, TimestampMixin):
    __tablename__ = "lectures"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    discipline_id: Mapped[str] = mapped_column(
        ForeignKey("disciplines.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    paper_style: Mapped[str] = mapped_column(String(32), default="lined")
    page_count: Mapped[int] = mapped_column(Integer, default=1)

    discipline: Mapped["Discipline"] = relationship(back_populates="lectures")
    scans: Mapped[list["Scan"]] = relationship(
        back_populates="lecture", cascade="all, delete-orphan"
    )
    blocks: Mapped[list["Block"]] = relationship(
        back_populates="lecture", cascade="all, delete-orphan"
    )
    events: Mapped[list["SyncEvent"]] = relationship(
        back_populates="lecture", cascade="all, delete-orphan"
    )


class Scan(Base, TimestampMixin):
    __tablename__ = "scans"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    lecture_id: Mapped[str] = mapped_column(
        ForeignKey("lectures.id", ondelete="CASCADE"), index=True
    )
    source_path: Mapped[str] = mapped_column(String(512), default="")
    processed_path: Mapped[str] = mapped_column(String(512), default="")
    image_hash: Mapped[str] = mapped_column(String(64), index=True, default="")
    status: Mapped[str] = mapped_column(String(32), default="uploaded")
    rotation: Mapped[int] = mapped_column(Integer, default=0)
    info: Mapped[dict] = mapped_column(JSON, default=dict)

    lecture: Mapped["Lecture"] = relationship(back_populates="scans")


class Block(Base, TimestampMixin):
    __tablename__ = "blocks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    lecture_id: Mapped[str] = mapped_column(
        ForeignKey("lectures.id", ondelete="CASCADE"), index=True
    )
    scan_id: Mapped[str | None] = mapped_column(
        ForeignKey("scans.id", ondelete="SET NULL"), nullable=True
    )
    page: Mapped[int] = mapped_column(Integer, default=0)
    x: Mapped[float] = mapped_column(Float, default=0.0)
    y: Mapped[float] = mapped_column(Float, default=0.0)
    w: Mapped[float] = mapped_column(Float, default=0.0)
    h: Mapped[float] = mapped_column(Float, default=0.0)
    z_index: Mapped[int] = mapped_column(Integer, default=0)
    png_path: Mapped[str] = mapped_column(String(512), default="")
    ocr_text: Mapped[str] = mapped_column(Text, default="")
    semantic: Mapped[str] = mapped_column(Text, default="")
    block_type: Mapped[str] = mapped_column(String(32), default="handwriting")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)

    lecture: Mapped["Lecture"] = relationship(back_populates="blocks")


class SyncEvent(Base, TimestampMixin):
    """History log entry. action: add | update | replace | attach | move | keep | delete."""

    __tablename__ = "sync_events"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    lecture_id: Mapped[str] = mapped_column(
        ForeignKey("lectures.id", ondelete="CASCADE"), index=True
    )
    scan_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    action: Mapped[str] = mapped_column(String(32), default="add")
    block_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    version: Mapped[int] = mapped_column(Integer, default=0)

    lecture: Mapped["Lecture"] = relationship(back_populates="events")


class PendingBlock(Base):
    """Staged CV output of a scan preview, awaiting user confirmation."""

    __tablename__ = "pending_blocks"
    __table_args__ = (UniqueConstraint("scan_id", "idx", name="uq_pending_scan_idx"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    scan_id: Mapped[str] = mapped_column(
        ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    idx: Mapped[int] = mapped_column(Integer, default=0)
    x: Mapped[float] = mapped_column(Float, default=0.0)
    y: Mapped[float] = mapped_column(Float, default=0.0)
    w: Mapped[float] = mapped_column(Float, default=0.0)
    h: Mapped[float] = mapped_column(Float, default=0.0)
    png_path: Mapped[str] = mapped_column(String(512), default="")
    ocr_text: Mapped[str] = mapped_column(Text, default="")
    semantic: Mapped[str] = mapped_column(Text, default="")
    block_type: Mapped[str] = mapped_column(String(32), default="handwriting")
    fingerprint: Mapped[str] = mapped_column(String(64), default="")
    used: Mapped[bool] = mapped_column(Boolean, default=False)
