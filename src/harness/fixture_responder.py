"""Deterministic fixture responder for DEMO MODE only.

This returns canned FTP responses so the full pipeline (grammar -> state ->
seed -> mutation -> response -> progress -> result) can be demonstrated WITHOUT
a live vsftpd server. It is NOT a network client and NEVER opens a socket.

>>> These responses are LOCAL FIXTURES, not real vsftpd output. <<<

The live path uses src/harness/ftp_client.py + runner.py against real vsftpd.
"""
from __future__ import annotations

from src.harness.ftp_client import FTPResponse

# Canonical "happy path" fixture replies, keyed by command verb.
_CANNED = {
    "USER": ("331", "331 Please specify the password."),
    "PASS": ("230", "230 Login successful."),
    "SYST": ("215", "215 UNIX Type: L8"),
    "PWD":  ("257", '257 "/" is the current directory'),
    "TYPE": ("200", "200 Switching to Binary mode."),
    "PASV": ("227", "227 Entering Passive Mode (127,0,0,1,117,48)."),
    "LIST": ("226", "226 Directory send OK."),
    "QUIT": ("221", "221 Goodbye."),
}

# Fixture reply used when a command has been mutated into something abnormal.
_ABNORMAL = ("500", "500 Syntax error, command unrecognized.")

BANNER = FTPResponse(code="220", raw="220 (vsFTPd 3.0.5) [FIXTURE]\r\n")


class FixtureResponder:
    """Mimics only what DEMO MODE needs: a per-command canned reply."""

    label = "LOCAL FIXTURE (not live vsftpd)"

    def banner(self) -> FTPResponse:
        return BANNER

    def respond(self, verb: str, mutated: bool = False) -> FTPResponse:
        verb = verb.upper()
        if mutated:
            code, text = _ABNORMAL
        else:
            code, text = _CANNED.get(verb, _ABNORMAL)
        return FTPResponse(code=code, raw=text + "\r\n")
