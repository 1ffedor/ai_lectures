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
