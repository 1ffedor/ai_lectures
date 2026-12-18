from app.services import simulation


def test_prompt_prioritises_board_fidelity():
    p = simulation.SYSTEM_PROMPT
    # Must reproduce the board's layout, blocks, arrows, tables and labels.
    assert 'ВЕРНОСТЬ ДОСКЕ' in p
    assert 'схему' in p and 'подписи' in p
    # Not a generic quiz/lesson or full-blown lab.
    assert 'викторин' in p
    assert 'учебную лабораторию' in p
    # Interactive state actually changes.
    assert 'состояние' in p


def test_user_message_asks_to_reproduce_board():
    src = open(simulation.__file__, encoding='utf-8').read()
    assert 'Воспроизведи эту доску' in src
