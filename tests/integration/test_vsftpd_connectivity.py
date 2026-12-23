"""Integration test: live vsftpd connectivity.

Requires a running local vsftpd SUT on 127.0.0.1:2121. SKIPS with a clear
message when the SUT is not available, so the default `pytest` run stays green
on a machine without WSL/vsftpd. NOT YET RUN in the build environment.
"""
import pytest

from src.harness.ftp_client import FTPClient
from src.harness.monitor import is_server_up

pytestmark = pytest.mark.integration
HOST, PORT = "127.0.0.1", 2121


@pytest.fixture(autouse=True)
def _require_sut():
    if not is_server_up(HOST, PORT):
        pytest.skip("SKIPPED: Live vsftpd integration environment is not available.")


def test_banner_and_login():
    c = FTPClient(HOST, PORT, timeout=5.0)
    banner = c.connect()
    assert banner.code == "220"
    assert c.send_raw("USER anonymous").code == "331"
    assert c.send_raw("PASS test@test").code == "230"
    c.send_raw("QUIT")
    c.close()
