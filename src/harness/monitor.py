"""Outcome classification (Phase 13 / Module 7).

Conservative, network-level classification of what happened during a run.
True process-death confirmation is heuristic for the MVP: a closed connection
with the server no longer accepting TCP is a crash CANDIDATE; a timeout with
the server still listening is a hang CANDIDATE. Confirmation requires replay.
"""
from __future__ import annotations

import socket
from enum import Enum


class Outcome(str, Enum):
    NORMAL = "NORMAL"
    TIMEOUT = "TIMEOUT"
    CONNECTION_RESET = "CONNECTION_RESET"
    CONNECTION_CLOSED = "CONNECTION_CLOSED"
    SERVER_UNAVAILABLE = "SERVER_UNAVAILABLE"
    ABNORMAL_TERMINATION = "ABNORMAL_TERMINATION"
    UNKNOWN = "UNKNOWN"


def classify_exception(exc: Exception) -> Outcome:
    from src.harness.ftp_client import FTPConnectionClosed
    if isinstance(exc, socket.timeout):
        return Outcome.TIMEOUT
    if isinstance(exc, ConnectionResetError):
        return Outcome.CONNECTION_RESET
    if isinstance(exc, FTPConnectionClosed):
        return Outcome.CONNECTION_CLOSED
    if isinstance(exc, ConnectionRefusedError):
        return Outcome.SERVER_UNAVAILABLE
    if isinstance(exc, OSError):
        return Outcome.SERVER_UNAVAILABLE
    return Outcome.ABNORMAL_TERMINATION


def is_server_up(host: str = "127.0.0.1", port: int = 2121, timeout: float = 2.0) -> bool:
    """Cheap liveness probe: can we open (and immediately close) a TCP socket?"""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False
