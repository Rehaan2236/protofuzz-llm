"""pytest bootstrap: ensure `src` is importable from the project root and
register the `integration` marker (tests needing a live vsftpd SUT)."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def pytest_configure(config):
    config.addinivalue_line(
        "markers", "integration: requires a running local vsftpd SUT on 127.0.0.1:2121"
    )
