"""Deterministic replay (Phase 14 / Module 10).

Resends the exact saved sequence to a (freshly reset) SUT and reports whether
the abnormal outcome reproduces. Only a reproduced candidate is a usable bug.

CLI:  python -m src.triage.replay crashes/crash_001
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from src.grammar.grammar import Grammar
from src.harness.monitor import Outcome
from src.harness.runner import run_sequence

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ABNORMAL = {Outcome.CONNECTION_CLOSED.value, Outcome.CONNECTION_RESET.value,
            Outcome.TIMEOUT.value, Outcome.SERVER_UNAVAILABLE.value,
            Outcome.ABNORMAL_TERMINATION.value}


def replay(crash_dir: Path, host: str = "127.0.0.1", port: int = 2121) -> bool:
    seq = json.loads((crash_dir / "sequence.json").read_text(encoding="utf-8"))
    meta_path = crash_dir / "metadata.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    lines = seq.get("mutated_sequence") or seq.get("sequence") or []

    print("REPLAY START")
    print(f"  crash : {crash_dir.name}")
    print(f"  seq   : {lines}")
    grammar = Grammar.from_file()
    result = run_sequence(lines, grammar, host, port, seed_id=seq.get("seed_id", "replay"))
    reproduced = result.outcome in ABNORMAL

    meta["reproduced"] = reproduced
    meta["replay_outcome"] = result.outcome
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print("REPLAY RESULT")
    print(f"  outcome : {result.outcome}")
    print("  " + ("CRASH/HANG REPRODUCED" if reproduced else "NOT REPRODUCED"))
    return reproduced


def _main(argv) -> int:
    if len(argv) < 2:
        print("usage: python -m src.triage.replay <crash_dir>")
        return 2
    d = Path(argv[1])
    if not d.exists():
        print(f"no such crash dir: {d}")
        return 2
    return 0 if replay(d) else 1


if __name__ == "__main__":
    raise SystemExit(_main(sys.argv))
