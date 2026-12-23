from src.feedback.progress import ProgressSignal


def test_progress_counts_new_then_zero():
    p = ProgressSignal()
    u1 = p.update(["220", "331"], ["CONNECTED"])
    assert u1["new_codes"] == 2 and u1["new_states"] == 1
    u2 = p.update(["220", "331"], ["CONNECTED"])  # nothing new
    assert u2["new_codes"] == 0 and u2["new_states"] == 0
    assert p.tests == 2
