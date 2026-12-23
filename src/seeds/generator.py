"""Grammar- and state-aware seed generator (Phase 7).

Produces a structurally valid, state-valid FTP command sequence and stores it
as JSON. Each command is rendered using the grammar's default field values.

CLI:  python -m src.seeds.generator [--out seeds/seed_001.json]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, List

from src.grammar.grammar import Grammar
from src.state.ftp_state import FTPStateMachine

PROJECT_ROOT = Path(__file__).resolve().parents[2]
SEEDS_DIR = PROJECT_ROOT / "seeds"

# Canonical "happy path" through the MVP subset. The generator verifies each
# step is legal in the current state before emitting it.
CANONICAL_PLAN = ["USER", "PASS", "SYST", "PWD", "TYPE", "PASV", "LIST", "QUIT"]


def render_command(grammar: Grammar, name: str) -> str:
    """Render `NAME arg1 arg2 ...` using default field values from the grammar."""
    fields = grammar.fields(name)
    parts = [name]
    for fname, fspec in fields.items():
        val = grammar.default_value(name, fname)
        if val == "" and not fspec.get("required", False):
            continue  # skip optional empty fields (e.g. LIST path)
        parts.append(val)
    return " ".join(parts)


def generate_seed(grammar: Grammar, seed_id: str = "seed_001") -> Dict:
    """Walk the canonical plan, emitting only state-legal commands.

    We advance the state machine using each command's FIRST declared success
    code so the walk is deterministic and offline (no server needed).
    """
    sm = FTPStateMachine(grammar)
    commands: List[Dict] = []
    for name in CANONICAL_PLAN:
        if not sm.can_execute(name):
            continue
        raw = render_command(grammar, name)
        state_before = sm.get_current_state()
        cmd = grammar.get_command(name) or {}
        codes = cmd.get("success_codes", [])
        # choose the success code that actually causes a transition, if any
        transitions = grammar.transitions(name)
        advance_code = next((c for c in codes if c in transitions), codes[0] if codes else None)
        sm.apply(name, advance_code)
        commands.append({
            "command": name,
            "raw": raw,
            "state_before": state_before,
            "state_after": sm.get_current_state(),
            "assumed_code": advance_code,
        })
    return {
        "id": seed_id,
        "commands": commands,
        "states": sm.states_reached(),
    }


def save_seed(seed: Dict, out: Path) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(seed, indent=2), encoding="utf-8")
    return out


def _main() -> int:
    ap = argparse.ArgumentParser(description="Generate a valid FTP seed sequence.")
    ap.add_argument("--out", default=str(SEEDS_DIR / "seed_001.json"))
    ap.add_argument("--id", default="seed_001")
    args = ap.parse_args()

    grammar = Grammar.from_file()
    seed = generate_seed(grammar, args.id)
    path = save_seed(seed, Path(args.out))
    print(f"Wrote {path}")
    for c in seed["commands"]:
        print(f"  {c['state_before']:>14}  ->  {c['raw']}")
    print("States reached:", " -> ".join(seed["states"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
