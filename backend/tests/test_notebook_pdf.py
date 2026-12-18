import io

from PIL import Image, ImageDraw
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4

from app.models import Block


def test_pdf_exports_all_a4_sheets_with_images_and_drawings(client, temp_db, tmp_path):
    discipline = client.post('/api/disciplines', json={'title': 'PDF'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Конспект', 'paper_style': 'grid'}).json()
    path = f"/api/lectures/{lecture['id']}"
    client.patch(path, json={'page_count': 2})
    (tmp_path / 'blocks').mkdir(exist_ok=True)
    image = Image.new('RGB', (250, 150), 'white')
    ImageDraw.Draw(image).rectangle((20, 20, 230, 120), outline='black', width=3)
    image.save(tmp_path / 'blocks/diagram.png')
    _, sessionmaker = temp_db
    with sessionmaker() as db:
        db.add(Block(lecture_id=lecture['id'], page=0, x=60, y=70, w=250, h=150, png_path='blocks/diagram.png', block_type='facsimile'))
        db.commit()
    annotation = client.post(path + '/annotations', json={'page': 1, 'tool': 'arrow', 'color': '#2a63f6', 'width': 4, 'points': [50, 60, 160, 200]})
    assert annotation.status_code == 201
    response = client.get(path + '/pdf')
    assert response.status_code == 200
    assert response.headers['content-type'] == 'application/pdf'
    assert 'attachment' in response.headers['content-disposition']
    reader = PdfReader(io.BytesIO(response.content))
    assert len(reader.pages) == 2
    for page in reader.pages:
        assert abs(float(page.mediabox.width) - A4[0]) < .01
        assert abs(float(page.mediabox.height) - A4[1]) < .01
    assert len(reader.pages[0].images) == 1
    assert b'2.997' in reader.pages[1].get_contents().get_data() or b'4 w' in reader.pages[1].get_contents().get_data()
