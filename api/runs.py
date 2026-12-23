"""Background run manager: launches the EXISTING CLI (python -m src.main ...)
as a subprocess, tracks it, and archives its artifacts per run.

Nothing here re-implements fuzzing. Each run gets a directory
results/runs/<run_id>/ holding:

  meta.json       status, config, timestamps, exit code, summary
  run.log         merged stdout/stderr of the CLI process
  progress.jsonl  per-test records (live modes; written by --progress-file)
  results.json    copy of results/results_<mode>.json produced by this run

Only one experiment runs at a time: the CLI writes shared files
(results/results_<mode>.json, crashes/crash_NNN) that are not safe to share
between concurrent processes.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from api import safety

RESULTS_DIR = safety.PROJECT_ROOT / "results"
# Overridable so the test-suite never writes into the real run history.
RUNS_DIR = Path(os.environ.get("PROTOFUZZ_API_RUNS_DIR") or RESULTS_DIR / "runs")
CRASH_DIR = safety.PROJECT_ROOT / "crashes"

TERMINAL = {"completed", "failed", "cancelled", "timeout", "interrupted"}
DEMO_TIMEOUT_S = 180
LIVE_TIMEOUT_PER_ITER_S = 60  # 9 commands x 5 s socket timeout, plus slack


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Run:
    id: str
    mode: str                         # demo | protofuzz | baseline
    status: str = "queued"
    iterations: Optional[int] = None
    rng: Optional[int] = None
    use_llm: bool = False
    llm_feedback: bool = False
    plateau_window: Optional[int] = None
    target: Optional[str] = None      # None for demo (no socket is opened)
    command: List[str] = field(default_factory=list)
    pid: Optional[int] = None
    created_at: str = field(default_factory=_now)
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    started_ts: Optional[float] = None
    duration_s: Optional[float] = None
    exit_code: Optional[int] = None
    error: Optional[str] = None
    cancel_requested: bool = False
    crash_dirs: List[str] = field(default_factory=list)
    has_results: bool = False
    summary: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class Busy(RuntimeError):
    pass


class RunManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()          # guards _runs / _active
        self._exclusive = threading.Lock()     # held while anything touches the SUT / shared files
        self._runs: Dict[str, Run] = {}
        self._procs: Dict[str, subprocess.Popen] = {}
        self._active: Optional[str] = None
        RUNS_DIR.mkdir(parents=True, exist_ok=True)
        self._load_history()

    # ------------------------------------------------------------ persistence
    def run_dir(self, run_id: str) -> Path:
        return RUNS_DIR / run_id

    def _save(self, run: Run) -> None:
        d = self.run_dir(run.id)
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "meta.json.tmp"
        tmp.write_text(json.dumps(run.to_dict(), indent=2), encoding="utf-8")
        tmp.replace(d / "meta.json")

    def _load_history(self) -> None:
        for meta in sorted(RUNS_DIR.glob("*/meta.json")):
            try:
                data = json.loads(meta.read_text(encoding="utf-8"))
                run = Run(**{k: v for k, v in data.items() if k in Run.__dataclass_fields__})
            except Exception:
                continue
            if run.status not in TERMINAL:
                # The API restarted while this run was in flight; we no longer
                # own the process and cannot vouch for its outcome.
                run.status = "interrupted"
                run.error = "API server restarted while the run was active; outcome unknown."
                run.finished_at = run.finished_at or _now()
                self._save(run)
            self._runs[run.id] = run

    # ------------------------------------------------------------------ query
    def list(self) -> List[Run]:
        with self._lock:
            return sorted(self._runs.values(), key=lambda r: r.created_at, reverse=True)

    def get(self, run_id: str) -> Optional[Run]:
        with self._lock:
            return self._runs.get(run_id)

    def active(self) -> Optional[Run]:
        with self._lock:
            return self._runs.get(self._active) if self._active else None

    # ------------------------------------------------------------- exclusivity
    def try_exclusive(self) -> bool:
        return self._exclusive.acquire(blocking=False)

    def release_exclusive(self) -> None:
        self._exclusive.release()

    # ------------------------------------------------------------------ start
    def start(self, mode: str, iterations: int, rng: int, use_llm: bool,
              llm_feedback: bool, plateau_window: int) -> Run:
        if not self.try_exclusive():
            act = self.active()
            raise Busy(f"run {act.id} ({act.mode}) is still active" if act
                       else "another operation is using the SUT")
        try:
            run_id = f"run_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{mode}_{uuid.uuid4().hex[:4]}"
            d = self.run_dir(run_id)
            d.mkdir(parents=True, exist_ok=True)
            progress = d / "progress.jsonl"

            args: List[str]
            if mode == "demo":
                args = ["--demo", "--rng", str(rng)]
            else:
                args = ["--run" if mode == "protofuzz" else "--baseline",
                        "--iterations", str(iterations),
                        "--progress-file", str(progress)]
                if mode == "protofuzz":
                    args += ["--plateau-window", str(plateau_window)]
                    if llm_feedback:
                        args.append("--llm-feedback")
            if not use_llm:
                args.append("--no-llm")
            argv = safety.python_module_argv("src.main", *args)

            run = Run(
                id=run_id, mode=mode,
                iterations=None if mode == "demo" else iterations,
                rng=rng if mode == "demo" else None,
                use_llm=use_llm,
                llm_feedback=llm_feedback if mode == "protofuzz" else False,
                plateau_window=plateau_window if mode == "protofuzz" else None,
                target=None if mode == "demo" else f"{safety.SUT_HOST}:{safety.SUT_PORT}",
                command=["python"] + argv[1:],
            )
            with self._lock:
                self._runs[run_id] = run
                self._active = run_id
            self._save(run)

            crashes_before = {p.name for p in CRASH_DIR.glob("crash_*")}
            logf = open(d / "run.log", "w", encoding="utf-8", errors="replace")
            try:
                proc = subprocess.Popen(
                    argv, cwd=str(safety.PROJECT_ROOT), env=safety.child_env(),
                    stdout=logf, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                )
            except Exception as exc:
                logf.close()
                run.status, run.error, run.finished_at = "failed", f"could not start process: {exc}", _now()
                self._save(run)
                raise
            run.pid = proc.pid
            run.status = "running"
            run.started_ts = time.time()
            run.started_at = _now()
            self._procs[run_id] = proc
            self._save(run)
        except Exception:
            with self._lock:
                self._active = None
            self._exclusive.release()
            raise
        # From here the watcher thread owns the exclusive lock and releases it.
        threading.Thread(target=self._watch, args=(run, proc, logf, crashes_before),
                         daemon=True).start()
        return run

    def cancel(self, run_id: str) -> Run:
        run = self.get(run_id)
        if run is None:
            raise KeyError(run_id)
        if run.status in TERMINAL:
            return run
        run.cancel_requested = True
        self._save(run)
        return run

    # ---------------------------------------------------------------- watcher
    def _watch(self, run: Run, proc: subprocess.Popen, logf, crashes_before) -> None:
        timeout = DEMO_TIMEOUT_S if run.mode == "demo" else 120 + (run.iterations or 1) * LIVE_TIMEOUT_PER_ITER_S
        deadline = time.time() + timeout
        reason = None
        rc: Optional[int] = None
        try:
            while True:
                try:
                    rc = proc.wait(timeout=0.5)
                    break
                except subprocess.TimeoutExpired:
                    if run.cancel_requested:
                        reason = "cancelled"
                    elif time.time() > deadline:
                        reason = "timeout"
                    if reason:
                        proc.terminate()
                        try:
                            rc = proc.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            proc.kill()
                            rc = proc.wait()
                        break
        finally:
            logf.close()

        run.exit_code = rc
        run.finished_at = _now()
        run.duration_s = round(time.time() - (run.started_ts or time.time()), 3)
        run.crash_dirs = sorted({p.name for p in CRASH_DIR.glob("crash_*")} - crashes_before)
        log = self.read_log_text(run.id)

        if reason == "cancelled":
            run.status = "cancelled"
            run.error = "Stopped by user. The CLI writes results only at the end, so no results file was produced."
        elif reason == "timeout":
            run.status = "timeout"
            run.error = f"Exceeded the {timeout}s safety timeout and was terminated."
        elif rc == 0:
            if run.mode == "demo":
                run.status = "completed"
                run.summary = parse_demo_log(log)
            else:
                res = RESULTS_DIR / f"results_{run.mode}.json"
                if res.exists() and res.stat().st_mtime >= (run.started_ts or 0) - 1:
                    shutil.copyfile(res, self.run_dir(run.id) / "results.json")
                    run.has_results = True
                    run.status = "completed"
                    run.summary = summarize_results(json.loads(res.read_text(encoding="utf-8")))
                else:
                    run.status = "failed"
                    run.error = "Process exited 0 but no fresh results file was written."
        else:
            run.status = "failed"
            if rc == 2 and "Live vsftpd SUT is unavailable" in log:
                run.error = f"Live vsftpd SUT unavailable at {safety.SUT_HOST}:{safety.SUT_PORT}. No fixture data was substituted."
            else:
                tail = [l for l in log.strip().splitlines() if l.strip()][-1:] or [""]
                run.error = f"CLI exited with code {rc}. {tail[0][:300]}"
        self._finish(run)

    def _finish(self, run: Run) -> None:
        self._save(run)
        with self._lock:
            self._procs.pop(run.id, None)
            if self._active == run.id:
                self._active = None
        self._exclusive.release()

    # ------------------------------------------------------------------ files
    def read_log_text(self, run_id: str) -> str:
        p = self.run_dir(run_id) / "run.log"
        return p.read_text(encoding="utf-8", errors="replace") if p.exists() else ""

    def read_log(self, run_id: str, offset: int, limit: int = 256_000) -> Dict[str, Any]:
        p = self.run_dir(run_id) / "run.log"
        if not p.exists():
            return {"text": "", "offset": 0, "size": 0}
        size = p.stat().st_size
        offset = max(0, min(offset, size))
        with open(p, "rb") as fh:
            fh.seek(offset)
            chunk = fh.read(limit)
        return {"text": chunk.decode("utf-8", errors="replace"), "offset": offset + len(chunk), "size": size}

    def read_events(self, run_id: str, after: int = 0, limit: int = 500,
                    include_steps: bool = True) -> Dict[str, Any]:
        p = self.run_dir(run_id) / "progress.jsonl"
        events: List[Dict[str, Any]] = []
        total = 0
        if p.exists():
            with open(p, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    total += 1
                    if total <= after or len(events) >= limit:
                        continue
                    try:
                        ev = json.loads(line)
                    except json.JSONDecodeError:
                        continue  # last line may be mid-write
                    if not include_steps:
                        ev.pop("steps", None)
                    events.append(ev)
        return {"events": events, "total": total, "after": after}

    def read_results(self, run_id: str) -> Optional[Dict[str, Any]]:
        p = self.run_dir(run_id) / "results.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


# ------------------------------------------------------------------ parsing
def summarize_results(s: Dict[str, Any]) -> Dict[str, Any]:
    dur = s.get("duration_s") or 0
    tests = s.get("tests_executed") or 0
    return {
        "tests_executed": tests,
        "unique_response_codes": len(s.get("unique_response_codes", [])),
        "unique_states": len(s.get("unique_states", [])),
        "hangs": s.get("hangs", 0),
        "crashes_candidate": s.get("crashes_candidate", 0),
        "crashes_confirmed": s.get("crashes_confirmed", 0),
        "api_calls": s.get("api_calls", 0),
        "duration_s": dur,
        "iterations_per_s": round(tests / dur, 3) if dur else None,
    }


_EXCH = re.compile(r"^\s*>>>\s(?P<sent>.*?)\s+<<<\s(?P<resp>(?P<code>\d{3})\b.*?)\s+\((?P<state>[A-Z_]+)\)\s*$")
_SEED = re.compile(r"^\s+(?P<state>[A-Z_]+)\s+->\s+(?P<raw>.+)$")
_PROG = re.compile(r"new_codes=(\d+) new_states=(\d+) total_codes=(\d+) total_states=(\d+)")
_STRAT = re.compile(r"strategy=(?P<strategy>\w+)(?:\s+state=(?P<state>\S+)\s+target=(?P<target>-?\d+)|\s+\(sequence-level\))")


def parse_demo_log(log: str) -> Dict[str, Any]:
    """Best-effort structure extracted from the demo's printed output.
    The raw log is always kept alongside; this is just for display."""
    out: Dict[str, Any] = {"fixture": "LOCAL FIXTURES - NOT LIVE VSFTPD" in log,
                           "seed": [], "exchanges": [], "banner": None}
    section = None
    for line in log.splitlines():
        if line.startswith("[") and "]" in line[:4]:
            section = line[1]
            continue
        if section == "1" and line.startswith("[OK] commands:"):
            out["commands"] = [c.strip() for c in line.split(":", 1)[1].split(",")]
        elif section == "2":
            m = _SEED.match(line)
            if m:
                out["seed"].append({"state": m["state"], "raw": m["raw"].strip()})
        elif section == "3":
            m = _STRAT.search(line)
            if m:
                out["mutation"] = {"strategy": m["strategy"], "state": m["state"],
                                   "target_index": int(m["target"]) if m["target"] else -1}
        elif section == "4":
            m = _EXCH.match(line)
            if m:
                out["exchanges"].append({"sent": m["sent"].strip(), "response": m["resp"].strip(),
                                         "code": m["code"], "state_after": m["state"]})
            elif line.strip().startswith("<<<"):
                out["banner"] = line.strip()[3:].strip()
        elif section == "5":
            m = _PROG.search(line)
            if m:
                out["progress"] = dict(zip(["new_codes", "new_states", "total_codes", "total_states"],
                                           map(int, m.groups())))
        elif section == "6" and line.strip():
            if "abnormal response code observed" in line:
                out["classification"] = "abnormal response code observed (fixture)"
            elif "all nominal" in line:
                out["classification"] = "all nominal (fixture)"
    return out
