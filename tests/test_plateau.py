from src.feedback.plateau import PlateauDetector


def test_plateau_triggers_after_window():
    d = PlateauDetector(window=3)
    assert not d.observe({"new_codes": 1, "new_states": 0, "new_logs": 0})
    assert not d.observe({"new_codes": 0, "new_states": 0, "new_logs": 0})
    assert not d.observe({"new_codes": 0, "new_states": 0, "new_logs": 0})
    assert d.observe({"new_codes": 0, "new_states": 0, "new_logs": 0})  # 3 stale -> plateau


def test_new_signal_resets_plateau():
    d = PlateauDetector(window=2)
    d.observe({"new_codes": 0, "new_states": 0, "new_logs": 0})
    d.observe({"new_codes": 1, "new_states": 0, "new_logs": 0})  # reset
    assert d.stale_count == 0
