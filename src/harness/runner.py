"""Sequence runner (Phase 9 / Module 5).

Executes a full FTP command sequence against the SUT, recording per-command
command / response / code / timestamp / state, plus an overall outcome.

CLI:  python -m src.harness.runner --seed seeds/seed_001.json
"""
from __future__ import annotations

import argparse
import json
import os
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from src.grammar.grammar import Grammar
from src.harness.ftp_client import FTPClient, FTPConnectionClosed
from src.harness.monitor import Outcome, classify_exception, is_server_up
from src.state.ftp_state import FTPStateMachine

PROJECT_ROOT = Path(__file__).resolve().parents[2]


@dataclass
class StepRecord:
    index: int
    command: str
    raw_sent: str
    response_code: str
    response_raw: str
    state_before: str
    state_after: str
    timestamp: float


@dataclass
class RunResult:
    seed_id: str
    outcome: str
    steps: List[Dict[str, Any]] = field(default_factory=list)
    response_codes: List[str] = field(default_factory=list)
    states_reached: List[str] = field(default_factory=list)
    error: Optional[str] = None
    duration_s: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _raw_lines(sequence: Any) -> List[str]:
    """Accept either a seed dict (with .commands[].raw) or a list of raw strings."""
    if isinstance(sequence, dict) and "commands" in sequence:
        return [c["raw"] for c in sequence["commands"]]
    if isinstance(sequence, list):
        return [s if isinstance(s, str) else s.get("raw", "") for s in sequence]
    raise TypeError("sequence must be a seed dict or list of raw command strings")


def run_sequence(
    sequence: Any,
    grammar: Grammar,
    host: str = "127.0.0.1",
    port: int = 2121,
    timeout: float = 5.0,
    seed_id: str = "seed",
) -> RunResult:
    lines = _raw_lines(sequence)
    sm = FTPStateMachine(grammar)
    client = FTPClient(host, port, timeout)
    result = RunResult(seed_id=seed_id, outcome=Outcome.NORMAL.value)
    t0 = time.time()

    try:
        banner = client.connect()
        result.response_codes.append(banner.code)
        for i, line in enumerate(lines):
            verb = line.strip().split(" ", 1)[0].upper()
            state_before = sm.get_current_state()
            try:
                if verb == "PASV":
                    resp = client.enter_passive(line)
                elif verb in ("LIST", "RETR"):
                    resp = client.data_command(line)
                else:
                    resp = client.send_raw(line)
            except Exception as exc:  # noqa: BLE001 - we classify every failure
                result.outcome = classify_exception(exc).value
                result.error = f"{type(exc).__name__}: {exc}"
                break

            sm.apply(verb, resp.code)
            result.steps.append(StepRecord(
                index=i, command=verb, raw_sent=line,
                response_code=resp.code, response_raw=resp.raw.strip(),
                state_before=state_before, state_after=sm.get_current_state(),
                timestamp=time.time(),
            ).__dict__)
            if resp.code:
                result.response_codes.append(resp.code)
    except Exception as exc:  # connection/banner failure
        result.outcome = classify_exception(exc).value
        result.error = f"{type(exc).__name__}: {exc}"
    finally:
        client.close()
        result.duration_s = round(time.time() - t0, 4)
        result.states_reached = sm.states_reached()

    # Promote a closed/reset/timeout to a crash/hang candidate only if the
    # server is now actually unreachable (crash) vs still up (hang).
    if result.outcome in (Outcome.CONNECTION_CLOSED.value, Outcome.CONNECTION_RESET.value,
                          Outcome.TIMEOUT.value, Outcome.SERVER_UNAVAILABLE.value,
                          Outcome.ABNORMAL_TERMINATION.value):
        up = is_server_up(host, port)
        result.error = (result.error or "") + f" | server_up_after={up}"
    return result


def _main() -> int:
    ap = argparse.ArgumentParser(description="Run one FTP seed sequence against the SUT.")
    ap.add_argument("--seed", default=str(PROJECT_ROOT / "seeds" / "seed_001.json"))
    ap.add_argument("--host", default=os.environ.get("PROTOFUZZ_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("PROTOFUZZ_PORT", "2121")))
    args = ap.parse_args()

    grammar = Grammar.from_file()
    seed = json.loads(Path(args.seed).read_text(encoding="utf-8"))
    result = run_sequence(seed, grammar, args.host, args.port, seed_id=seed.get("id", "seed"))

    print(f"[{result.outcome}] seed={result.seed_id} ({result.duration_s}s)")
    for s in result.steps:
        print(f"  >>> {s['raw_sent']:<28} <<< {s['response_code']}  ({s['state_after']})")
    if result.error:
        print("  note:", result.error)
    print("States reached:", " -> ".join(result.states_reached))
    print("Response codes:", ", ".join(result.response_codes))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
