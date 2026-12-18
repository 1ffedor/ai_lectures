"""Parsing of study schedules from ICS calendars and CSV/Excel tables.

The parser is deliberately tolerant: it never raises on a bad row, and it
returns a flat list of ``ScheduleEntry`` items plus the derived list of unique
subject names. The API layer is responsible for turning those names into
disciplines.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import re
from dataclasses import asdict, dataclass
from typing import Iterable

MAX_ENTRIES = 500


@dataclass
class ScheduleEntry:
    title: str
    starts_at: str = ""
    ends_at: str = ""
    location: str = ""
    description: str = ""
    subject: str = ""


_DAY_NAMES = {
    "понедельник": 0, "пн": 0,
    "вторник": 1, "вт": 1,
    "среда": 2, "ср": 2,
    "четверг": 3, "чт": 3,
    "пятница": 4, "пт": 4,
    "суббота": 5, "сб": 5,
    "воскресенье": 6, "вс": 6,
}

# Header lookups for tabular schedules. The first matching column wins.
_COLUMN_ALIASES = {
    "subject": ("предмет", "дисциплина", "subject", "course", "курс", "lesson", "тема"),
    "title": ("название", "title", "событие", "event"),
    "day": ("день", "day", "день недели"),
    "date": ("дата", "date", "starts_at", "начало", "start"),
    "time": ("время", "time", "пара"),
    "start": ("start_time", "начало_время", "start"),
    "end": ("end_time", "конец_время", "end"),
    "location": ("аудитория", "кабинет", "место", "room", "location", "ауд"),
    "teacher": ("преподаватель", "учитель", "teacher", "lecturer"),
}


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip())


def _normalize_header(name: str) -> str:
    return _clean(name).lower().strip(" :")


def _match_column(header: list[str], kind: str) -> int | None:
    norm = [_normalize_header(h) for h in header]
    for alias in _COLUMN_ALIASES[kind]:
        for i, h in enumerate(norm):
            if h == alias or h.startswith(alias):
                return i
    return None


def _parse_recurrence(rule: str) -> dict:
    """Extract the subset of RRULE fields we need to expand days."""
    out: dict = {}
    for part in (rule or "").split(";"):
        if "=" not in part:
            continue
        key, value = part.split("=", 1)
        key = key.strip().upper()
        value = value.strip()
        if key in {"FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY"}:
            out[key] = value
    return out


def _unfold_ics(text: str) -> list[str]:
    """RFC 5545 allows long lines folded with CRLF + space/tab."""
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw.startswith((" ", "\t")) and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    return lines


def _unescape_ics(value: str) -> str:
    return (
        value.replace("\\n", " ").replace("\\N", " ")
        .replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")
    )


def _parse_ics_datetime(field: str, params: dict) -> tuple[str, str]:
    """Return (iso datetime or '', raw day name).

    Supports three shapes:
      - datetime with TZID/value param: 20260112T090000 (with TZID)
      - UTC: 20260112T090000Z
      - day-only: 20260112
    """
    field = field.strip()
    tzid = _param(params, "TZID")
    if len(field) >= 15 and field[8] == "T":
        try:
            parsed = dt.datetime.strptime(field[:15], "%Y%m%dT%H%M%S")
        except ValueError:
            return "", ""
        if field.endswith("Z"):
            return parsed.strftime("%Y-%m-%dT%H:%M:%SZ"), ""
        if tzid:
            return parsed.strftime("%Y-%m-%dT%H:%M:%S"), ""
        return parsed.strftime("%Y-%m-%dT%H:%M:%S"), ""
    try:
        day = dt.datetime.strptime(field[:8], "%Y%m%d")
        return day.strftime("%Y-%m-%d"), ""
    except ValueError:
        return "", ""


def _param(params: str, name: str) -> str:
    for part in params.split(";"):
        if "=" in part:
            key, value = part.split("=", 1)
            if key.strip().upper() == name:
                return value.strip().strip('"')
    return ""


def parse_ics(text: str) -> list[ScheduleEntry]:
    entries: list[ScheduleEntry] = []
    current: dict | None = None
    in_event = False
    lines = _unfold_ics(text)
    for line in lines:
        upper = line.upper()
        if upper == "BEGIN:VEVENT":
            current = {}
            in_event = True
            continue
        if upper == "END:VEVENT":
            if current is not None:
                title = _clean(_unescape_ics(current.get("SUMMARY", "")))
                if title:
                    summary = _clean(_unescape_ics(current.get("SUMMARY", "")))
                    subject = _clean(_unescape_ics(current.get("CATEGORIES", "")))
                    if not subject:
                        subject = title.split(" (")[0].strip()
                    entries.append(
                        ScheduleEntry(
                            title=summary,
                            starts_at=current.get("DTSTART", ""),
                            ends_at=current.get("DTEND", ""),
                            location=_clean(_unescape_ics(current.get("LOCATION", ""))),
                            description=_clean(_unescape_ics(current.get("DESCRIPTION", ""))),
                            subject=subject or title,
                        )
                    )
            current = None
            in_event = False
            if len(entries) >= MAX_ENTRIES:
                break
            continue
        if not in_event or current is None or ":" not in line:
            continue
        name_part, _, value = line.partition(":")
        name = name_part.split(";", 1)[0].strip().upper()
        if name in {"DTSTART", "DTEND"}:
            iso, _ = _parse_ics_datetime(value, name_part.partition(";")[2])
            current[name] = iso
        elif name in {"SUMMARY", "LOCATION", "DESCRIPTION", "CATEGORIES"}:
            current[name] = value
    return entries


def _split_time(value: str) -> tuple[str, str]:
    """Parse '09:00-10:30' / '09.00' / '9:00' into a normalized 24h pair."""
    match = re.search(r"(\d{1,2})[:.\-]?(\d{2})?", value or "")
    if not match:
        return "", ""
    hour, minute = int(match.group(1)), int(match.group(2) or "0")
    if hour > 23 or minute > 59:
        return "", ""
    parts = re.split(r"\s*[-–—]\s*", value)
    start = f"{hour:02d}:{minute:02d}"
    end = ""
    if len(parts) > 1:
        match2 = re.search(r"(\d{1,2})[:.\-]?(\d{2})?", parts[1])
        if match2:
            h2, m2 = int(match2.group(1)), int(match2.group(2) or "0")
            if h2 <= 23 and m2 <= 59:
                end = f"{h2:02d}:{m2:02d}"
    return start, end


def parse_rows(rows: list[list[str]]) -> list[ScheduleEntry]:
    """Parse a tabular schedule. First non-empty row is the header."""
    if not rows:
        return []
    header_idx = next((i for i, row in enumerate(rows) if any(_clean(c) for c in row)), None)
    if header_idx is None:
        return []
    header = [_clean(c) for c in rows[header_idx]]
    col = {kind: _match_column(header, kind) for kind in _COLUMN_ALIASES}
    col["subject"] = col["subject"] if col["subject"] is not None else col.get("title")
    if col["subject"] is None and col.get("day") is None and col.get("time") is None:
        # Header-less: assume [subject, day, time, location] or [subject].
        cols = len(header)
        if cols >= 4:
            col = {"subject": 0, "day": 1, "time": 2, "location": 3,
                   "title": None, "date": None, "start": None, "end": None, "teacher": None}
        else:
            col = {"subject": 0, "day": None, "time": None, "location": None,
                   "title": None, "date": None, "start": None, "end": None, "teacher": None}

    def cell(row: list[str], kind: str) -> str:
        index = col.get(kind)
        if index is None or index >= len(row):
            return ""
        return _clean(row[index])

    entries: list[ScheduleEntry] = []
    for row in rows[header_idx + 1:]:
        if not any(_clean(c) for c in row):
            continue
        subject = cell(row, "subject")
        title = cell(row, "title") or subject
        if not subject:
            continue
        day = cell(row, "day")
        date = cell(row, "date")
        time_value = cell(row, "time")
        start = cell(row, "start")
        end = cell(row, "end")
        if time_value:
            parsed_start, parsed_end = _split_time(time_value)
            start = start or parsed_start
            end = end or parsed_end
        starts_at = date
        if starts_at and start and "T" not in starts_at:
            starts_at = f"{starts_at}T{start}"
        elif not starts_at and day and start:
            starts_at = f"{day} {start}".strip()
        entries.append(
            ScheduleEntry(
                title=title,
                starts_at=starts_at,
                ends_at=(f"{date}T{end}" if date and end else (f"{day} {end}".strip() if day and end else "")),
                location=cell(row, "location"),
                description=cell(row, "teacher"),
                subject=subject,
            )
        )
        if len(entries) >= MAX_ENTRIES:
            break
    return entries


def parse_csv_bytes(data: bytes) -> list[ScheduleEntry]:
    text = data.decode("utf-8-sig", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(text[:2048], delimiters=";,\t")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    return parse_rows(rows)


def parse_xlsx_bytes(data: bytes) -> list[ScheduleEntry]:
    try:
        from openpyxl import load_workbook  # type: ignore
    except ImportError:  # pragma: no cover - optional dependency
        raise ValueError("XLSX не поддерживается: не установлен openpyxl")
    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    sheet = wb.active
    rows: list[list[str]] = []
    for row in sheet.iter_rows(values_only=True):
        rows.append(["" if c is None else str(c) for c in row])
    wb.close()
    return parse_rows(rows)


def parse_schedule_bytes(data: bytes, filename: str = "") -> list[ScheduleEntry]:
    lower = filename.lower()
    if lower.endswith(".ics"):
        return parse_ics(data.decode("utf-8-sig", errors="replace"))
    if lower.endswith((".xlsx", ".xlsm")):
        return parse_xlsx_bytes(data)
    if lower.endswith((".xls",)):
        raise ValueError("Формат .xls не поддерживается — сохраните файл как .xlsx или CSV")
    return parse_csv_bytes(data)


def parse_schedule_text(text: str) -> list[ScheduleEntry]:
    stripped = text.strip()
    if stripped.upper().startswith("BEGIN:VCALENDAR"):
        return parse_ics(stripped)
    return parse_rows([row.split(";") for row in stripped.splitlines() if row.strip()])


def unique_subjects(entries: Iterable[ScheduleEntry]) -> list[str]:
    seen: set[str] = set()
    subjects: list[str] = []
    for entry in entries:
        subject = _clean(entry.subject or entry.title)
        if subject and subject.lower() not in seen:
            seen.add(subject.lower())
            subjects.append(subject)
    return subjects


def fetch_url(url: str, timeout: float = 10.0) -> tuple[bytes, str]:
    """Fetch a schedule from a public URL (ICS, CSV or XLSX)."""
    from urllib.parse import urlparse
    from urllib.request import Request, urlopen

    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Поддерживаются только http/https ссылки")
    request = Request(url, headers={"User-Agent": "BoardSyncAI/0.1 (+schedule-import)"})
    with urlopen(request, timeout=timeout) as response:  # noqa: S310 (scheme validated above)
        data = response.read(2 * 1024 * 1024)
        name = (parsed.path or "").rsplit("/", 1)[-1]
        content_type = response.headers.get("Content-Type", "")
    if not name and "calendar" in content_type:
        name = "schedule.ics"
    elif not name and "csv" in content_type:
        name = "schedule.csv"
    return data, name


def to_dicts(entries: Iterable[ScheduleEntry]) -> list[dict]:
    return [asdict(e) for e in entries]
