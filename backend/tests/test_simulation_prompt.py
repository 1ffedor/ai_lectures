from app.services import simulation


def test_prompt_reproduces_board_layout_without_overlap():
    p = simulation.SYSTEM_PROMPT
    # Reproduce the board's elements and their relative placement.
    assert 'ВОСПРОИЗВЕСТИ' in p
    assert 'ОБЩЕЕ РАСПОЛОЖЕНИЕ' in p
    assert 'подписи' in p and 'стрелк' in p
    # Clean readable layout: no overlapping / no absolute pile-up.
    assert 'НЕ ПЕРЕКРЫВАЮТ' in p
    assert 'не перекрывается' in p
    assert 'flexbox' in p and 'grid' in p
    # Light clean UI, not a green chalkboard.
    assert 'зелёную доску' in p
    # Live model, not a quiz or generic lab.
    assert 'викторин' in p
    assert 'состояние' in p


def test_user_message_asks_to_reproduce_board():
    src = open(simulation.__file__, encoding='utf-8').read()
    assert 'Воспроизведи эту доску' in src
