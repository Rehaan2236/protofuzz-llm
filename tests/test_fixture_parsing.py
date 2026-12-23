"""Unit tests over the UNIT TEST FIXTURE replies (no live server)."""
import json
import socket
import threading
from pathlib import Path

from src.harness.ftp_client import FTPClient

FIXTURES = Path(__file__).parent / "fixtures" / "ftp_responses.json"


def _load():
    return json.loads(FIXTURES.read_text(encoding="utf-8"))


def _fake_server(banner: bytes, reply: bytes):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", 0))
    srv.listen(1)
    host, port = srv.getsockname()

    def handle():
        conn, _ = srv.accept()
        with conn:
            conn.sendall(banner)
            try:
                conn.settimeout(2.0)
                conn.recv(4096)
            except Exception:
                pass
            conn.sendall(reply)
        srv.close()

    threading.Thread(target=handle, daemon=True).start()
    return host, port


def test_fixture_file_is_labeled():
    data = _load()
    assert "UNIT TEST FIXTURE" in data["_comment"]


def test_single_line_reply_parsed_from_fixture():
    data = _load()
    host, port = _fake_server(
        data["banner"].encode(), data["replies"]["USER anonymous"].encode()
    )
    c = FTPClient(host, port, timeout=2.0)
    banner = c.connect()
    assert banner.code == "220"
    resp = c.send_raw("USER anonymous")
    assert resp.code == "331"
    c.close()
