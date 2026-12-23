from src.triage import crash_detector
from src.harness.monitor import Outcome


def test_ok_is_not_a_candidate():
    res = {"outcome": Outcome.NORMAL.value}
    assert crash_detector.classify(res, "127.0.0.1", 59999) is None


def test_timeout_when_server_down_is_crash_or_hang():
    # port 59999 is almost certainly closed -> is_server_up() False
    res = {"outcome": Outcome.TIMEOUT.value}
    kind = crash_detector.classify(res, "127.0.0.1", 59999)
    assert kind in ("crash", "hang")  # server unreachable -> crash branch
