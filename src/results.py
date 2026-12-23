"""Results recording + CSV/graph export. No fabricated values: everything here
is written only from real runs performed on your machine.
"""
from __future__ import annotations

import csv
import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RESULTS_DIR = PROJECT_ROOT / "results"


@dataclass
class RunStats:
    mode: str                       # "protofuzz" or "baseline"
    tests_executed: int = 0
    unique_response_codes: List[str] = field(default_factory=list)
    unique_states: List[str] = field(default_factory=list)
    hangs: int = 0
    crashes_candidate: int = 0
    crashes_confirmed: int = 0
    api_calls: int = 0
    duration_s: float = 0.0
    per_test: List[Dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def save_json(stats: RunStats) -> Path:
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    out = RESULTS_DIR / f"results_{stats.mode}.json"
    out.write_text(json.dumps(stats.to_dict(), indent=2), encoding="utf-8")
    return out


def export_csv() -> Path:
    """Flatten whatever results_*.json exist into results/results.csv."""
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    rows: List[Dict[str, Any]] = []
    for jf in sorted(RESULTS_DIR.glob("results_*.json")):
        s = json.loads(jf.read_text(encoding="utf-8"))
        rows.append({
            "mode": s["mode"],
            "tests_executed": s["tests_executed"],
            "unique_response_codes": len(s["unique_response_codes"]),
            "unique_states": len(s["unique_states"]),
            "hangs": s["hangs"],
            "crashes_candidate": s["crashes_candidate"],
            "crashes_confirmed": s["crashes_confirmed"],
            "api_calls": s["api_calls"],
            "duration_s": s["duration_s"],
        })
    out = RESULTS_DIR / "results.csv"
    if rows:
        with open(out, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
    return out


def export_json() -> Path:
    """Combine all results_*.json into results/results.json (list of runs).

    Returns the path even if empty-sourced; the file is written only when at
    least one real run exists, so no fabricated values are ever produced.
    """
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    runs = []
    for jf in sorted(RESULTS_DIR.glob("results_*.json")):
        runs.append(json.loads(jf.read_text(encoding="utf-8")))
    out = RESULTS_DIR / "results.json"
    if runs:
        out.write_text(json.dumps(runs, indent=2), encoding="utf-8")
    return out


def export_graphs() -> List[Path]:
    """Response-diversity and state-reach bar charts from results_*.json.
    Returns [] if matplotlib is unavailable or no results exist yet.
    """
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except Exception:
        return []
    files = sorted(RESULTS_DIR.glob("results_*.json"))
    if not files:
        return []
    data = [json.loads(f.read_text(encoding="utf-8")) for f in files]
    modes = [d["mode"] for d in data]
    out_paths: List[Path] = []

    for metric, fname, title in [
        (lambda d: len(d["unique_response_codes"]), "response_diversity.png", "Unique response codes"),
        (lambda d: len(d["unique_states"]), "state_reach.png", "Unique states reached"),
    ]:
        fig, ax = plt.subplots(figsize=(5, 3.2))
        ax.bar(modes, [metric(d) for d in data])
        ax.set_title(title)
        ax.set_ylabel("count")
        fig.tight_layout()
        p = RESULTS_DIR / fname
        fig.savefig(p, dpi=120)
        plt.close(fig)
        out_paths.append(p)
    return out_paths
