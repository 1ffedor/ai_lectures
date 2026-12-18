from app.db.base import init_db
from app.models import Block, Discipline, Lecture, Scan, SyncEvent


def test_models_create_tables(temp_db):
    engine, _ = temp_db
    init_db(engine)
    names = set(engine.dialect.get_table_names(engine.connect()))
    assert {"disciplines", "lectures", "scans", "blocks", "sync_events"} <= names


def test_relation_discipline_lecture(temp_db):
    _, TestingSession = temp_db
    with TestingSession() as db:
        d = Discipline(title="Матан")
        db.add(d)
        db.flush()
        lec = Lecture(discipline_id=d.id, title="Лекция 1")
        db.add(lec)
        db.flush()
        scan = Scan(lecture_id=lec.id)
        db.add(scan)
        db.flush()
        block = Block(lecture_id=lec.id, scan_id=scan.id, x=1, y=2, w=3, h=4)
        db.add(block)
        db.add(SyncEvent(lecture_id=lec.id, action="add", block_id=block.id))
        db.commit()

        assert db.query(Lecture).filter_by(discipline_id=d.id).count() == 1
        assert db.query(Block).filter_by(lecture_id=lec.id).count() == 1
        assert db.query(SyncEvent).filter_by(lecture_id=lec.id).count() == 1
