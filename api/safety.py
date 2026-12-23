"""Network-safety boundary for the dashboard API.

The live fuzzer may ONLY target the project's isolated local vsftpd SUT. This
module is the single place the API decides the target, and it is enforced
server-side regardless of what any client sends:

  * the target is a constant, never read from a request;
  * request models forbid unknown fields, so a client cannot smuggle in
    ``host`` / ``port`` / ``target``;
  * every CLI command line is built here and checked to contain no
    ``--host`` / ``--port`` override;
  * the child-process environment has PROTOFUZZ_HOST / PROTOFUZZ_PORT forced
    to the loopback SUT (python-dotenv does not override existing variables,
    so a stray value in .env cannot redirect the fuzzer either).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import List

PROJECT_ROOT = Path(__file__).resolve().parents[1]

SUT_HOST = "127.0.0.1"
SUT_PORT = 2121

MAX_LIVE_ITERATIONS = 5000
MAX_PLATEAU_WINDOW = 1000

_FORBIDDEN_FLAGS = {"--host", "--port"}

# Environment variables that must never reach an API response.
SECRET_ENV_KEYS = {"ANTHROPIC_API_KEY"}


class UnsafeCommand(RuntimeError):
    """Raised when a command line would override the fixed SUT target."""


def assert_safe_argv(argv: List[str]) -> List[str]:
    for tok in argv:
        flag = tok.split("=", 1)[0]
        if flag in _FORBIDDEN_FLAGS:
            raise UnsafeCommand(f"refusing to pass target override {flag!r} to the fuzzer")
    return argv


def python_module_argv(module: str, *args: str) -> List[str]:
    """[<this interpreter>, -m, module, *args] -- argument array, never a shell string."""
    return assert_safe_argv([sys.executable, "-m", module, *[str(a) for a in args]])


def child_env() -> dict:
    env = dict(os.environ)
    env["PROTOFUZZ_HOST"] = SUT_HOST
    env["PROTOFUZZ_PORT"] = str(SUT_PORT)
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def llm_key_configured() -> bool:
    """True if an Anthropic key is available (env or .env). Never returns the value."""
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        env_file = PROJECT_ROOT / ".env"
        if env_file.exists():
            for line in env_file.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.strip().startswith("ANTHROPIC_API_KEY="):
                    key = line.split("=", 1)[1].strip()
                    break
    return bool(key) and "REPLACE_ME" not in key
