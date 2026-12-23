"""Read-only access to artifacts the backend writes (grammar, results, crashes,
reports, seeds, mutations). Nothing here fabricates data: a missing file is
reported as missing."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from api import safety
from src.grammar.validator import validate_grammar

ROOT = safety.PROJECT_ROOT
GRAMMAR_DIR = ROOT / "grammar"
FALLBACK = GRAMMAR_DIR / "ftp_grammar.json"
GENERATED = GRAMMAR_DIR / "ftp_grammar.generated.json"
CACHE = GRAMMAR_DIR / ".cache" / "grammar.json"
RESULTS = ROOT / "results"
CRASHES = ROOT / "crashes"
REPORTS = ROOT / "reports"
SEEDS = ROOT / "seeds"
MUTATIONS = ROOT / "mutations"

DOWNLOAD_ROOTS = [RESULTS, REPORTS, CRASHES, SEEDS, MUTATIONS]
DOWNLOAD_SUFFIXES = {".json", ".jsonl", ".csv", ".png", ".md", ".txt", ".log"}


def _mtime(p: Path) -> str:
    return datetime.fromtimestamp(p.stat().st_mtime, timezone.utc).isoformat()


def rel(p: Path) -> str:
    return p.resolve().relative_to(ROOT).as_posix()


def safe_artifact_path(relpath: str) -> Optional[Path]:
    """Resolve a project-relative path; only allow known artifact dirs/types."""
    try:
        p = (ROOT / relpath).resolve()
    except (OSError, ValueError):
        return None
    if p.suffix.lower() not in DOWNLOAD_SUFFIXES or not p.is_file():
        return None
    for root in DOWNLOAD_ROOTS:
        try:
            p.relative_to(root.resolve())
            return p
        except ValueError:
            continue
    return None


# ------------------------------------------------------------------ grammar
def grammar_stats(data: Dict[str, Any]) -> Dict[str, int]:
    cmds = data.get("commands", {}) if isinstance(data, dict) else {}
    fields = sum(len(c.get("fields", {})) for c in cmds.values() if isinstance(c, dict))
    transitions = sum(len(c.get("transitions", {})) for c in cmds.values() if isinstance(c, dict))
    enum_values = sum(len(f.get("values", [])) for c in cmds.values() if isinstance(c, dict)
                      for f in c.get("fields", {}).values() if isinstance(f, dict))
    return {"commands": len(cmds), "states": len(data.get("states", [])) if isinstance(data, dict) else 0,
            "fields": fields, "transitions": transitions, "enum_values": enum_values}


def _grammar_entry(path: Path, provenance: str, description: str) -> Dict[str, Any]:
    entry: Dict[str, Any] = {"path": rel(path) if path.exists() else path.relative_to(ROOT).as_posix(),
                             "exists": path.exists(), "provenance": provenance,
                             "description": description}
    if not path.exists():
        return entry
    entry["modified_at"] = _mtime(path)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        entry.update(valid=False, errors=[f"invalid JSON: {e}"], data=None)
        return entry
    errs = validate_grammar(data)
    entry.update(valid=not errs, errors=errs, data=data, stats=grammar_stats(data))
    return entry


def grammars() -> List[Dict[str, Any]]:
    return [
        _grammar_entry(FALLBACK, "fallback",
                       "Hand-written, committed grammar. Used whenever --no-llm is set or Claude extraction "
                       "is unavailable/invalid."),
        _grammar_entry(GENERATED, "llm_generated",
                       "Written by src/grammar/extractor.py only after Claude output passed validation."),
        _grammar_entry(CACHE, "llm_cache",
                       "Extractor cache. When present and valid, LLM-enabled runs use it instead of calling Claude again."),
    ]


# ------------------------------------------------------------------ results
def cli_results() -> List[Dict[str, Any]]:
    """The CLI's own output files in results/ (latest run per mode)."""
    out = []
    for jf in sorted(RESULTS.glob("results_*.json")):
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception as e:
            out.append({"path": rel(jf), "error": f"unreadable: {e}"})
            continue
        out.append({"path": rel(jf), "modified_at": _mtime(jf), "mode": data.get("mode"), "data": data})
    return out


def export_files() -> List[Dict[str, Any]]:
    files = []
    for name in ["results.json", "results.csv", "response_diversity.png", "state_reach.png"]:
        p = RESULTS / name
        if p.exists():
            files.append({"path": rel(p), "name": name, "size": p.stat().st_size, "modified_at": _mtime(p)})
    for p in sorted(RESULTS.glob("results_*.json")):
        files.append({"path": rel(p), "name": p.name, "size": p.stat().st_size, "modified_at": _mtime(p)})
    return files


# ------------------------------------------------------------------ crashes
def _read_json(p: Path) -> Any:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def crash_signature(meta: Dict[str, Any]) -> str:
    """Heuristic grouping key. No stack traces are captured by the backend, so
    this groups by observable outcome + mutation provenance only."""
    err = (meta.get("error") or "").split(":", 1)[0].split("|", 1)[0].strip()
    return "|".join(str(x) for x in [meta.get("kind"), meta.get("outcome"), err,
                                     meta.get("mutation_strategy"), meta.get("mutation_target_state")])


def list_crashes() -> List[Dict[str, Any]]:
    out = []
    for d in sorted(CRASHES.glob("crash_*")):
        if not d.is_dir():
            continue
        meta = _read_json(d / "metadata.json") or {}
        report = REPORTS / f"{d.name}.md"
        out.append({
            "id": d.name, "path": rel(d), "metadata": meta,
            "signature": crash_signature(meta) if meta else None,
            "report": rel(report) if report.exists() else None,
            "files": [rel(f) for f in sorted(d.iterdir()) if f.is_file()],
        })
    return out


def crash_detail(crash_id: str) -> Optional[Dict[str, Any]]:
    d = CRASHES / crash_id
    if not d.is_dir() or not crash_id.startswith("crash_") or d.resolve().parent != CRASHES.resolve():
        return None
    report = REPORTS / f"{crash_id}.md"
    logs = d / "logs.txt"
    meta = _read_json(d / "metadata.json") or {}
    return {
        "id": crash_id, "path": rel(d), "metadata": meta,
        "signature": crash_signature(meta) if meta else None,
        "sequence": _read_json(d / "sequence.json"),
        "responses": _read_json(d / "responses.json"),
        "logs": logs.read_text(encoding="utf-8", errors="replace") if logs.exists() else None,
        "report_path": rel(report) if report.exists() else None,
        "report": report.read_text(encoding="utf-8", errors="replace") if report.exists() else None,
    }


# ------------------------------------------------------------- seeds/muts
def list_json_dir(d: Path) -> List[Dict[str, Any]]:
    out = []
    for p in sorted(d.glob("*.json")):
        out.append({"name": p.stem, "path": rel(p), "modified_at": _mtime(p), "size": p.stat().st_size})
    return out
