from app.db.base import init_db
from app.models import Block, Discipline, Lecture, Scan, SyncEvent


def test_models_create_tables(temp_db):
    engine, _ = temp_db
    init_db(engine)
    names = set(engine.dialect.get_table_names(engine.connect()))
    assert {"disciplines", "lectures", "scans", "blocks", "sync_events"} <= names


def test_init_db_adds_lecture_meta_column_to_existing_sqlite(tmp_path):
    """A database created before `lectures.meta` existed is upgraded in place."""
    from sqlalchemy import create_engine, inspect, text

    from app.db.base import init_db

    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}", connect_args={"check_same_thread": False})
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE lectures (id VARCHAR(32) PRIMARY KEY, discipline_id VARCHAR(32), title VARCHAR(255), paper_style VARCHAR(32), page_count INTEGER)"))
    assert 'meta' not in {c['name'] for c in inspect(engine).get_columns('lectures')}

    init_db(engine)
    assert 'meta' in {c['name'] for c in inspect(engine).get_columns('lectures')}
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO lectures (id, discipline_id, title, paper_style, page_count) VALUES ('l1', 'd1', 'L', 'lined', 1)"))
        assert conn.execute(text("SELECT meta FROM lectures WHERE id = 'l1'")).scalar() in (None, '{}')
    engine.dispose()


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
