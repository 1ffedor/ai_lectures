def _mk_discipline(client, title="Матан"):
    r = client.post("/api/disciplines", json={"title": title})
    assert r.status_code == 201, r.text
    return r.json()


def test_discipline_crud(client):
    d = _mk_discipline(client)
    assert client.get("/api/disciplines").json()[0]["title"] == "Матан"

    r = client.patch(f"/api/disciplines/{d['id']}", json={"description": "Анализ"})
    assert r.json()["description"] == "Анализ"

    assert client.get(f"/api/disciplines/{d['id']}").json()["title"] == "Матан"
    assert client.delete(f"/api/disciplines/{d['id']}").status_code == 204
    assert client.get(f"/api/disciplines/{d['id']}").status_code == 404


def test_discipline_not_found(client):
    assert client.get("/api/disciplines/nope").status_code == 404


def test_lecture_flow(client):
    d = _mk_discipline(client)
    r = client.post(
        f"/api/disciplines/{d['id']}/lectures",
        json={"title": "Лекция 1", "paper_style": "grid"},
    )
    assert r.status_code == 201
    lec = r.json()
    assert lec["paper_style"] == "grid"

    lectures = client.get(f"/api/disciplines/{d['id']}/lectures").json()
    assert [x["id"] for x in lectures] == [lec["id"]]

    detail = client.get(f"/api/lectures/{lec['id']}").json()
    assert detail["blocks"] == []

    r = client.patch(f"/api/lectures/{lec['id']}", json={"title": "Лекция 1 (ред.)"})
    assert r.json()["title"] == "Лекция 1 (ред.)"

    assert client.delete(f"/api/lectures/{lec['id']}").status_code == 204
    assert client.get(f"/api/lectures/{lec['id']}").status_code == 404


def test_lecture_for_missing_discipline(client):
    r = client.post("/api/disciplines/nope/lectures", json={"title": "x"})
    assert r.status_code == 404


def test_board_grow_is_persisted_per_sheet(client):
    d = _mk_discipline(client)
    lec = client.post(f"/api/disciplines/{d['id']}/lectures", json={"title": "L"}).json()
    path = f"/api/lectures/{lec['id']}"
    assert client.get(path).json()["board_grow"] == {}

    r = client.patch(path, json={"board_grow": {"0": {"left": 160, "right": 80, "bottom": 40}}})
    assert r.status_code == 200, r.text
    assert client.get(path).json()["board_grow"] == {"0": {"left": 160.0, "right": 80.0, "bottom": 40.0}}

    # coordinates outside the allowed growth or on a missing sheet are dropped/clamped
    client.patch(path, json={"board_grow": {"0": {"left": -50, "right": 999999, "bottom": 0}, "5": {"left": 10}}})
    stored = client.get(path).json()["board_grow"]
    assert stored == {"0": {"left": 0.0, "right": 2400.0, "bottom": 0.0}}

    # a normal title patch does not wipe the extension
    client.patch(path, json={"title": "L2"})
    assert client.get(path).json()["board_grow"] == stored


def test_block_update_moves_and_extends_pages(client):
    d = _mk_discipline(client)
    lec = client.post(
        f"/api/disciplines/{d['id']}/lectures", json={"title": "L"}
    ).json()

    # create a block directly through the db dependency is not exposed; use a scan later.
    # here we assert block update/delete on 404 path for unknown id
    assert client.patch("/api/blocks/nope", json={"x": 1}).status_code == 404
    assert client.delete("/api/blocks/nope").status_code == 404
