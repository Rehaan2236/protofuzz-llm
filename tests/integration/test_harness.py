"""Integration tests: require a live local vsftpd SUT on 127.0.0.1:2121.
They auto-skip when no server is reachable, so `pytest` stays green on a plain
dev box. Run them with the SUT up to validate the real end-to-end path.
"""
import pytest

from src.grammar.grammar import Grammar
from src.harness.monitor import is_server_up
from src.harness.runner import run_sequence
from src.seeds.generator import generate_seed

pytestmark = pytest.mark.integration

HOST, PORT = "127.0.0.1", 2121


@pytest.fixture(autouse=True)
def _require_sut():
    if not is_server_up(HOST, PORT):
        pytest.skip("vsftpd SUT not running on 127.0.0.1:2121 (start it first)")


def test_valid_seed_runs_clean():
    g = Grammar.from_file()
    seed = generate_seed(g)
    result = run_sequence(seed, g, HOST, PORT, seed_id=seed["id"])
    assert result.outcome == "OK"
    # should have authenticated and reached transfer-ready at least
    assert "AUTHENTICATED" in result.states_reached
    assert "230" in result.response_codes  # login successful
