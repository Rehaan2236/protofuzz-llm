"""Minimal TCP FTP control-channel client (Phase 9 / Module 4).

Plain sockets only (NOT scapy) because the FTP control channel is line-based
text. Handles multiline replies and PASV + LIST data transfers so the normal
"happy path" completes cleanly and does not look like a false hang.
"""
from __future__ import annotations

import re
import socket
from dataclasses import dataclass, field
from typing import List, Optional, Tuple


class FTPConnectionClosed(Exception):
    """Server closed the connection unexpectedly (possible crash signal)."""


@dataclass
class FTPResponse:
    code: str
    raw: str
    multiline: bool = False

    @property
    def ok(self) -> bool:
        return bool(self.code) and self.code[0] in "123"


@dataclass
class _LineReader:
    sock: socket.socket
    buf: bytes = b""

    def readline(self, timeout: float) -> bytes:
        self.sock.settimeout(timeout)
        while b"\r\n" not in self.buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                line, self.buf = self.buf, b""
                return line  # may be b"" -> caller treats as closed
            self.buf += chunk
        line, self.buf = self.buf.split(b"\r\n", 1)
        return line + b"\r\n"


class FTPClient:
    def __init__(self, host: str = "127.0.0.1", port: int = 2121, timeout: float = 5.0) -> None:
        self.host, self.port, self.timeout = host, port, timeout
        self.sock: Optional[socket.socket] = None
        self.reader: Optional[_LineReader] = None
        self._pasv: Optional[Tuple[str, int]] = None

    # ---- connection -------------------------------------------------------
    def connect(self) -> FTPResponse:
        self.sock = socket.create_connection((self.host, self.port), timeout=self.timeout)
        self.reader = _LineReader(self.sock)
        return self._read_response()  # 220 banner

    def close(self) -> None:
        try:
            if self.sock:
                self.sock.close()
        finally:
            self.sock = None
            self.reader = None

    # ---- low-level IO -----------------------------------------------------
    def _read_response(self) -> FTPResponse:
        assert self.reader is not None
        first = self.reader.readline(self.timeout)
        if not first:
            raise FTPConnectionClosed("no data; server closed connection")
        text = first.decode(errors="replace")
        code = text[:3] if len(text) >= 3 and text[:3].isdigit() else ""
        lines = [text]
        multiline = len(text) >= 4 and text[3] == "-"
        if multiline:
            while True:
                nxt = self.reader.readline(self.timeout)
                if not nxt:
                    break
                ntext = nxt.decode(errors="replace")
                lines.append(ntext)
                if len(ntext) >= 4 and ntext[:3].isdigit() and ntext[3] == " " and ntext[:3] == code:
                    break
        return FTPResponse(code=code, raw="".join(lines), multiline=multiline)

    def send_raw(self, line: str) -> FTPResponse:
        """Send one raw command line (terminator appended if absent) and read the reply."""
        if self.sock is None:
            raise FTPConnectionClosed("not connected")
        payload = line if line.endswith(("\r\n", "\n")) else line + "\r\n"
        self.sock.sendall(payload.encode(errors="replace"))
        return self._read_response()

    # ---- PASV + LIST helpers ---------------------------------------------
    def enter_passive(self, pasv_line: str = "PASV") -> FTPResponse:
        resp = self.send_raw(pasv_line)
        m = re.search(r"\(([^)]*)\)", resp.raw)
        if resp.code == "227" and m:
            nums = [n for n in re.findall(r"\d+", m.group(1))]
            if len(nums) >= 6:
                ip = ".".join(nums[:4])
                port = int(nums[4]) * 256 + int(nums[5])
                self._pasv = (ip, port)
        return resp

    def data_command(self, line: str) -> FTPResponse:
        """Run a data-channel command (e.g. LIST) using the last PASV address.

        Opens the data socket, sends the command, reads the 150 reply, drains
        the data socket, then reads the final 226 reply. Returns the FINAL
        control reply (the one that reflects success/failure of the transfer).
        """
        if self._pasv is None:
            # No valid passive address (e.g. mutation broke PASV). Fall back to
            # a plain send; the server will usually reply 425/503.
            return self.send_raw(line)
        ip, port = self._pasv
        data_sock = socket.create_connection((ip, port), timeout=self.timeout)
        try:
            self.send_raw(line)              # 150 Opening ...
            data_sock.settimeout(self.timeout)
            while True:
                chunk = data_sock.recv(4096)
                if not chunk:
                    break
        finally:
            data_sock.close()
            self._pasv = None
        return self._read_response()         # 226 Transfer complete
