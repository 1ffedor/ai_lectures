def test_annotation_persists_on_page_and_can_be_erased(client):
    discipline = client.post('/api/disciplines', json={'title': 'Drawing'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Notes'}).json()
    path = f"/api/lectures/{lecture['id']}"
    client.patch(path, json={'page_count': 2})
    response = client.post(path + '/annotations', json={'page': 1, 'tool': 'arrow', 'color': '#2a63f6', 'width': 4, 'points': [50, 60, 160, 200]})
    assert response.status_code == 201
    block = response.json()
    assert block['block_type'] == 'annotation'
    assert block['meta']['points'] == [50, 60, 160, 200]
    assert client.get(path).json()['blocks'][0]['id'] == block['id']
    assert client.delete('/api/blocks/' + block['id']).status_code == 204
    assert client.get(path).json()['page_count'] == 2
    assert client.get(path).json()['blocks'] == []


def test_annotation_may_extend_infinitely_in_all_directions_but_not_to_infinity(client):
    discipline = client.post('/api/disciplines', json={'title': 'Workspace'}).json()
    lecture = client.post(f"/api/disciplines/{discipline['id']}/lectures", json={'title': 'Wide'}).json()
    path = f"/api/lectures/{lecture['id']}/annotations"
    # the drawing field is infinite: left (negative x), up (negative y), right and down past A4
    extended = client.post(path, json={'page': 0, 'tool': 'line', 'color': '#2a63f6', 'width': 3, 'points': [-120, -40, 950, 1300]})
    assert extended.status_code == 201
    assert extended.json()['meta']['points'] == [-120, -40, 950, 1300]
    # but a runaway coordinate is still rejected on any axis
    too_far = client.post(path, json={'page': 0, 'tool': 'line', 'color': '#2a63f6', 'width': 3, 'points': [-5000, 0, 0, 0]})
    assert too_far.status_code == 400
    above_top = client.post(path, json={'page': 0, 'tool': 'line', 'color': '#2a63f6', 'width': 3, 'points': [0, -5000, 10, 10]})
    assert above_top.status_code == 400
