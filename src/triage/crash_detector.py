"""Crash / hang candidate detection + artifact capture (Phase 13 / Module 10).

A RunResult is a candidate when its outcome is abnormal. We classify:
  - crash candidate: connection closed/reset AND server not reachable after
  - hang  candidate: timeout (server may still be up)
Nothing is called a CONFIRMED crash here -- confirmation requires replay.py.

Artifacts for each candidate land in crashes/crash_NNN/.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from src.harness.monitor import Outcome, is_server_up

PROJECT_ROOT = Path(__file__).resolve().parents[2]
CRASH_DIR = PROJECT_ROOT / "crashes"

ABNORMAL = {
    Outcome.CONNECTION_CLOSED.value,
    Outcome.CONNECTION_RESET.value,
    Outcome.TIMEOUT.value,
    Outcome.SERVER_UNAVAILABLE.value,
    Outcome.ABNORMAL_TERMINATION.value,
}


def classify(result: Dict[str, Any], host: str = "127.0.0.1", port: int = 2121) -> Optional[str]:
    """Return 'crash', 'hang', or None."""
    outcome = result.get("outcome")
    if outcome not in ABNORMAL:
        return None
    up = is_server_up(host, port)
    if outcome == Outcome.TIMEOUT.value and up:
        return "hang"
    if not up:
        return "crash"
    return "hang"  # abnormal close but server still up -> treat as hang candidate


def _next_dir() -> Path:
    CRASH_DIR.mkdir(parents=True, exist_ok=True)
    n = 1
    while (CRASH_DIR / f"crash_{n:03d}").exists():
        n += 1
    d = CRASH_DIR / f"crash_{n:03d}"
    d.mkdir()
    return d


def capture(
    result: Dict[str, Any],
    mutation: Optional[Dict[str, Any]],
    kind: str,
    server_log: str = "",
) -> Path:
    """Write sequence.json, responses.json, metadata.json, logs.txt."""
    d = _next_dir()
    sequence = [s["raw_sent"] for s in result.get("steps", [])]
    (d / "sequence.json").write_text(json.dumps({
        "seed_id": result.get("seed_id"),
        "sequence": sequence,
        "mutated_sequence": (mutation or {}).get("mutated_sequence", sequence),
    }, indent=2), encoding="utf-8")
    (d / "responses.json").write_text(json.dumps(result.get("steps", []), indent=2), encoding="utf-8")
    (d / "metadata.json").write_text(json.dumps({
        "crash_id": d.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "kind": kind,
        "outcome": result.get("outcome"),
        "error": result.get("error"),
        "seed_id": result.get("seed_id"),
        "mutation_strategy": (mutation or {}).get("strategy"),
        "mutation_target_state": (mutation or {}).get("state"),
        "states_reached": result.get("states_reached"),
        "response_codes": result.get("response_codes"),
        "reproduced": None,  # set by replay.py
    }, indent=2), encoding="utf-8")
    (d / "logs.txt").write_text(server_log or "NOT CAPTURED (no server log supplied)\n", encoding="utf-8")
    return d
