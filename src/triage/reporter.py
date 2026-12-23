"""Readable crash report generator (Phase 15 / Module 10).

Turns a crashes/crash_NNN/ directory into reports/crash_NNN.md.

CLI:  python -m src.triage.reporter crashes/crash_001
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
REPORTS = PROJECT_ROOT / "reports"


def build_report(crash_dir: Path) -> Path:
    meta = json.loads((crash_dir / "metadata.json").read_text(encoding="utf-8"))
    seq = json.loads((crash_dir / "sequence.json").read_text(encoding="utf-8"))
    responses = json.loads((crash_dir / "responses.json").read_text(encoding="utf-8"))
    logs = (crash_dir / "logs.txt").read_text(encoding="utf-8")

    repro = meta.get("reproduced")
    repro_str = "Not yet replayed" if repro is None else ("REPRODUCED" if repro else "NOT reproduced")

    lines = [
        f"# Crash report: {meta.get('crash_id')}",
        "",
        f"- **Kind:** {meta.get('kind')}",
        f"- **Outcome:** {meta.get('outcome')}",
        f"- **Protocol state at fault:** {meta.get('mutation_target_state')}",
        f"- **Mutation strategy:** {meta.get('mutation_strategy')}",
        f"- **Reproduction status:** {repro_str}",
        f"- **Timestamp (UTC):** {meta.get('timestamp')}",
        "",
        "## Command sequence",
        "```",
        *(seq.get("mutated_sequence") or seq.get("sequence") or []),
        "```",
        "",
        "## Server responses",
        "```",
        *[f"{s.get('raw_sent','')}  ->  {s.get('response_code','')}" for s in responses],
        "```",
        "",
        "## States reached",
        "```",
        " -> ".join(meta.get("states_reached") or []),
        "```",
        "",
        "## Server log",
        "```",
        logs.strip(),
        "```",
        "",
        "## Notes",
        meta.get("error") or "(none)",
        "",
    ]
    REPORTS.mkdir(parents=True, exist_ok=True)
    out = REPORTS / f"{meta.get('crash_id')}.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    return out


def _main(argv) -> int:
    if len(argv) < 2:
        print("usage: python -m src.triage.reporter <crash_dir>")
        return 2
    out = build_report(Path(argv[1]))
    print(f"Wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main(sys.argv))
