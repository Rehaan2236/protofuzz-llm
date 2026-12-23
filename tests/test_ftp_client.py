import socket
import threading

import pytest

from src.harness.ftp_client import FTPClient, FTPResponse


def _fake_server(script):
    """Spin up a localhost TCP server that replays `script` (list of bytes) in
    response to each line it receives. Returns (host, port, thread)."""
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", 0))
    srv.listen(1)
    host, port = srv.getsockname()

    def handle():
        conn, _ = srv.accept()
        with conn:
            for chunk in script:
                conn.sendall(chunk)
                # read one client line between replies (banner has no preceding read)
                try:
                    conn.settimeout(2.0)
                    conn.recv(4096)
                except Exception:
                    pass
        srv.close()

    t = threading.Thread(target=handle, daemon=True)
    t.start()
    return host, port, t


def test_multiline_response_parsing():
    script = [
        b"220-Welcome\r\n220 Ready\r\n",       # banner (multiline)
        b"331 Need password\r\n",              # reply to USER
    ]
    host, port, _ = _fake_server(script)
    c = FTPClient(host, port, timeout=2.0)
    banner = c.connect()
    assert banner.code == "220" and banner.multiline
    resp = c.send_raw("USER anonymous")
    assert resp.code == "331"
    c.close()
