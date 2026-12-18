import cv2
import numpy as np

from app.config import get_settings
from app.services.facsimile import clean_facsimile, page_blocks, remove_repeated_regions
from app.services import scan


def test_faint_chalk_and_diagram_remain_visible():
    board = np.full((300, 400, 3), (55, 100, 65), dtype=np.uint8)
    cv2.rectangle(board, (40, 40), (160, 140), (235, 235, 235), 4)
    cv2.arrowedLine(board, (160, 90), (260, 90), (235, 235, 235), 3)
    clean = clean_facsimile(board)
    assert clean[40, 80].mean() < 80
    assert clean[90, 210].mean() < 80
    assert clean[200, 200].mean() > 245


def test_long_facsimile_appends_a4_pages(client, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, 'tokenwave_api_key', 'test')
    monkeypatch.setattr(scan, 'recognize_board', lambda *_: {'bbox': [0, 0, 1000, 1000], 'text': 'graph'})
    image = np.full((1500, 400, 3), 250, dtype=np.uint8)
    for y in range(60, 1450, 120):
        cv2.rectangle(image, (50, y), (350, y + 60), (20, 20, 20), 3)
    parts = page_blocks(clean_facsimile(image))
    assert len(parts) > 1
    d = client.post('/api/disciplines', json={'title': 'A4'}).json()
    lecture = client.post(f"/api/disciplines/{d['id']}/lectures", json={'title': 'Схемы'}).json()
    path = f"/api/lectures/{lecture['id']}"
    photo = cv2.imencode('.png', image)[1].tobytes()
    preview = client.post(path + '/scan/preview', files={'file': ('board.png', photo, 'image/png')})
    assert preview.status_code == 200
    result = preview.json()
    applied = client.post(path + '/scan/apply', json={'scan_id': result['scan_id'], 'plan': result['plan']})
    assert applied.status_code == 200
    detail = client.get(path).json()
    assert detail['page_count'] > 1
    assert all(b['y'] + b['h'] <= 1123 for b in detail['blocks'])
    again = client.post(path + '/scan/preview', files={'file': ('board.png', photo, 'image/png')}).json()
    assert all(item['action'] == 'keep' for item in again['plan'])


def test_overlap_removes_closeup_from_wider_image():
    old = np.full((420, 400, 3), 255, np.uint8)
    for i, line in enumerate(['IRQ 1 ISR 40 ms', 'MOV AL, 20h', 'OUT 20h, AL', 'IRQ 6 ISR 60ms', 'IRET / CPU']):
        cv2.putText(old, line, (12, 55 + i * 70), cv2.FONT_HERSHEY_SIMPLEX, .85, (15, 15, 15), 2)
    wide = np.full((460, 850, 3), 255, np.uint8)
    cv2.putText(wide, 'NEW DIAGRAM', (35, 100), cv2.FONT_HERSHEY_SIMPLEX, 1, (15, 15, 15), 3)
    cv2.rectangle(wide, (40, 150), (350, 350), (15, 15, 15), 3)
    small = cv2.resize(old, (320, 336))
    wide[45:381, 520:840] = small
    result, count = remove_repeated_regions(wide, [old])
    assert count == 1
    assert result is not None
    assert result.shape[1] < 450
    assert np.count_nonzero(result < 100) > 500


def test_cleanup_existing_repeat_is_undoable(client, temp_db, tmp_path):
    from app.models import Block
    discipline = client.post('/api/disciplines', json={'title': 'Duplicates'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Notes'}).json()
    path = f"/api/lectures/{lecture['id']}"
    client.patch(path, json={'page_count': 2})
    (tmp_path / 'blocks').mkdir(exist_ok=True)
    image = np.full((400, 400, 3), 255, np.uint8)
    cv2.putText(image, 'IRQ 1 40ms', (20, 200), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 0, 0), 3)
    cv2.imwrite(str(tmp_path / 'blocks' / 'same.png'), image)
    _, sessionmaker = temp_db
    with sessionmaker() as db:
        for i in range(2):
            db.add(Block(lecture_id=lecture['id'], page=i, x=60, y=64, w=400, h=400,
                         z_index=i, png_path='blocks/same.png', block_type='facsimile'))
        db.commit()
    result = client.post(path + '/deduplicate').json()
    assert result['changed'] == 1
    assert len(result['blocks']) == 1
    reverted = client.post(path + '/undo').json()
    assert reverted['reverted'] == 1
    assert reverted['page_count'] == 2
    assert len(reverted['blocks']) == 2
