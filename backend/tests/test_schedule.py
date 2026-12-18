import io

from app.services import schedule as sched


ICS = """BEGIN:VCALENDAR\r
VERSION:2.0\r
PRODID:-//Test//Schedule//EN\r
BEGIN:VEVENT\r
UID:1\r
SUMMARY:Математический анализ (лекция)\r
DTSTART:20260112T090000\r
DTEND:20260112T103000\r
LOCATION:А-301\r
DESCRIPTION:Иванов И.И.\r
END:VEVENT\r
BEGIN:VEVENT\r
UID:2\r
SUMMARY:Физика (семинар)\r
DTSTART:20260113T110000\r
DTEND:20260113T123000\r
LOCATION:Б-102\r
END:VEVENT\r
END:VCALENDAR\r
"""


def test_parse_ics_extracts_entries_and_subjects():
    entries = sched.parse_ics(ICS)
    assert len(entries) == 2
    assert entries[0].title == "Математический анализ (лекция)"
    assert entries[0].starts_at == "2026-01-12T09:00:00"
    assert entries[0].ends_at == "2026-01-12T10:30:00"
    assert entries[0].location == "А-301"
    assert entries[1].title == "Физика (семинар)"
    subjects = sched.unique_subjects(entries)
    assert subjects == ["Математический анализ", "Физика"]


def test_parse_csv_rows_with_headers():
    data = "предмет;день;время;аудитория\nМатематика;Пн;09:00-10:30;А-1\nФизика;Вт;11:00;Б-2\n".encode("utf-8")
    entries = sched.parse_csv_bytes(data)
    assert len(entries) == 2
    assert entries[0].subject == "Математика"
    assert entries[0].starts_at == "Пн 09:00"
    assert entries[0].ends_at == "Пн 10:30"
    assert entries[0].location == "А-1"
    assert entries[1].starts_at == "Вт 11:00"
    assert sched.unique_subjects(entries) == ["Математика", "Физика"]


def test_parse_schedule_bytes_detects_format():
    assert len(sched.parse_schedule_bytes(ICS.encode("utf-8"), "cal.ics")) == 2
    assert len(sched.parse_schedule_bytes("Предмет,День,Время\nИнформатика,Ср,10:00\n".encode("utf-8"), "s.csv")) == 1


def test_parse_ics_skips_events_without_summary_and_unescapes():
    raw = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260112T090000\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:A\\, B\nDTSTART:20260112T090000\nEND:VEVENT\nEND:VCALENDAR"
    entries = sched.parse_ics(raw)
    assert [e.title for e in entries] == ["A, B"]


def test_fetch_url_rejects_non_http():
    import pytest
    with pytest.raises(ValueError):
        sched.fetch_url("file:///etc/passwd")


def test_import_from_text_creates_disciplines(client):
    r = client.post("/api/schedule/import", json={"text": ICS})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["subjects"] == ["Математический анализ", "Физика"]
    assert len(data["created"]) == 2
    assert data["existing"] == []
    listing = client.get("/api/disciplines").json()
    titles = {d["title"] for d in listing}
    assert {"Математический анализ", "Физика"} <= titles


def test_import_does_not_duplicate_existing_subjects(client):
    first = client.post("/api/schedule/import", json={"text": ICS}).json()
    assert len(first["created"]) == 2
    second = client.post("/api/schedule/import", json={"text": ICS}).json()
    assert second["created"] == []
    assert len(second["existing"]) == 2
    assert len(client.get("/api/disciplines").json()) == 2


def test_import_can_skip_creating_subjects(client):
    data = client.post("/api/schedule/import", json={"text": ICS, "create_subjects": False}).json()
    assert len(data["subjects"]) == 2
    assert data["created"] == []
    assert client.get("/api/disciplines").json() == []


def test_import_from_file_upload(client):
    r = client.post(
        "/api/schedule/upload",
        files={"file": ("schedule.csv", io.BytesIO("Предмет;День;Время\nХимия;Ср;10:00\n".encode("utf-8")), "text/csv")},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["subjects"] == ["Химия"]
    assert len(data["created"]) == 1


def test_import_requires_input(client):
    assert client.post("/api/schedule/import", json={}).status_code == 400


def test_import_rejects_unparseable(client):
    r = client.post("/api/schedule/import", json={"text": "мусор без формата"})
    assert r.status_code == 400
