"""Validate an FTP grammar dict before any other module trusts it.

This is the safety boundary between "LLM output" and "code that drives the
fuzzer". The Claude-extracted grammar MUST pass this validator before use.

Inputs:  a grammar dict (or path via the CLI).
Outputs: a list of human-readable error strings. Empty list == valid.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List

ALLOWED_FIELD_TYPES = {"string", "int", "enum"}
REQUIRED_TOP_LEVEL = {"protocol", "terminator", "states", "commands"}


def validate_grammar(data: Dict[str, Any]) -> List[str]:
    errors: List[str] = []

    if not isinstance(data, dict):
        return ["grammar root must be a JSON object"]

    missing = REQUIRED_TOP_LEVEL - set(data.keys())
    if missing:
        errors.append(f"missing top-level keys: {sorted(missing)}")

    states = data.get("states", [])
    if not isinstance(states, list) or not states:
        errors.append("'states' must be a non-empty list")
        states = []
    state_set = set(states)

    commands = data.get("commands", {})
    if not isinstance(commands, dict) or not commands:
        errors.append("'commands' must be a non-empty object")
        commands = {}

    for name, spec in commands.items():
        where = f"command '{name}'"
        if not isinstance(spec, dict):
            errors.append(f"{where}: must be an object")
            continue
        if "syntax" not in spec:
            errors.append(f"{where}: missing 'syntax'")
        # valid_states
        vstates = spec.get("valid_states")
        if not isinstance(vstates, list) or not vstates:
            errors.append(f"{where}: 'valid_states' must be a non-empty list")
        else:
            for st in vstates:
                if state_set and st not in state_set:
                    errors.append(f"{where}: valid_state '{st}' not declared in top-level 'states'")
        # fields
        fields = spec.get("fields", {})
        if not isinstance(fields, dict):
            errors.append(f"{where}: 'fields' must be an object")
            fields = {}
        for fname, fspec in fields.items():
            fwhere = f"{where} field '{fname}'"
            if not isinstance(fspec, dict):
                errors.append(f"{fwhere}: must be an object")
                continue
            ftype = fspec.get("type")
            if ftype not in ALLOWED_FIELD_TYPES:
                errors.append(f"{fwhere}: type '{ftype}' not in {sorted(ALLOWED_FIELD_TYPES)}")
            if ftype == "enum" and not fspec.get("values"):
                errors.append(f"{fwhere}: enum field needs a non-empty 'values' list")
            # range sanity
            lo, hi = fspec.get("min_length"), fspec.get("max_length")
            if lo is not None and hi is not None and lo > hi:
                errors.append(f"{fwhere}: min_length {lo} > max_length {hi}")
        # transitions must reference known states
        for code, target in spec.get("transitions", {}).items():
            if not (isinstance(code, str) and code.isdigit() and len(code) == 3):
                errors.append(f"{where}: transition key '{code}' is not a 3-digit code")
            if state_set and target not in state_set:
                errors.append(f"{where}: transition target '{target}' not in 'states'")

    return errors


def is_valid(data: Dict[str, Any]) -> bool:
    return not validate_grammar(data)


def _main(argv: List[str]) -> int:
    path = Path(argv[1]) if len(argv) > 1 else (
        Path(__file__).resolve().parents[2] / "grammar" / "ftp_grammar.json"
    )
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    errs = validate_grammar(data)
    if not errs:
        print(f"[OK] grammar valid: {path}")
        return 0
    print(f"[FAIL] grammar invalid: {path}")
    for e in errs:
        print("  -", e)
    return 1


if __name__ == "__main__":
    raise SystemExit(_main(sys.argv))
