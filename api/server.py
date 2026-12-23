"""PROTOFUZZ-LLM dashboard API -- a thin adapter over the existing backend.

Long-running experiments (demo / live fuzz / baseline / replay / export) are
executed through the existing CLI entry points as subprocesses. Quick,
side-effect-free inspection (grammar validation, seed generation, mutation
preview) calls the existing Python functions directly.

Run (from the project root):
    uvicorn api.server:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import json
import platform
import re
import subprocess
import time
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from api import artifacts as A
from api import safety
from api.runs import RunManager, Busy, TERMINAL, summarize_results

from src.baseline.random_mutator import mutate_seed_random
from src.grammar.grammar import Grammar
from src.harness.monitor import is_server_up
from src.mutation import strategies as S
from src.mutation.mutator import mutate_seed, save_mutation
from src.seeds.generator import generate_seed, save_seed
from src.state.ftp_state import FTPStateMachine

app = FastAPI(title="PROTOFUZZ-LLM API", version="1.0.0",
              description="Local-only adapter over the PROTOFUZZ-LLM fuzzer. Target is fixed to 127.0.0.1:2121.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173",
                   "http://localhost:4173", "http://127.0.0.1:4173"],
    allow_methods=["GET", "POST"], allow_headers=["*"],
)
runs = RunManager()
NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")


# ------------------------------------------------------------------ errors
class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, detail: Any = None) -> None:
        self.status, self.code, self.message, self.detail = status, code, message, detail


def _err(status: int, code: str, message: str, detail: Any = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message, "detail": detail}})


@app.exception_handler(ApiError)
async def _api_error(_: Request, exc: ApiError):
    return _err(exc.status, exc.code, exc.message, exc.detail)


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    detail = [{"loc": list(e.get("loc", [])), "msg": e.get("msg")} for e in exc.errors()]
    return _err(422, "invalid_request", "Request failed validation.", detail)


@app.exception_handler(Exception)
async def _unhandled(_: Request, exc: Exception):
    return _err(500, "internal_error", f"{type(exc).__name__}: {exc}")


class Strict(BaseModel):
    # Unknown fields are rejected -- this is how host/port/target smuggling is refused.
    model_config = ConfigDict(extra="forbid")


# ------------------------------------------------------------------ helpers
def _sut_up(timeout: float = 0.6) -> bool:
    return is_server_up(safety.SUT_HOST, safety.SUT_PORT, timeout=timeout)


def _require_sut() -> None:
    if not _sut_up(1.5):
        raise ApiError(503, "sut_unavailable",
                       f"Live vsftpd SUT is not reachable at {safety.SUT_HOST}:{safety.SUT_PORT}. "
                       "Start it inside WSL2 with `bash scripts/start_sut.sh`. No fixture data is substituted.")


def _load_grammar(source: str) -> Grammar:
    if source == "fallback":
        return Grammar.from_file(A.FALLBACK)
    entry = next(g for g in A.grammars() if g["provenance"] == "llm_generated")
    if not entry["exists"]:
        raise ApiError(404, "grammar_missing", "No Claude-generated grammar exists yet (grammar/ftp_grammar.generated.json).")
    if not entry["valid"]:
        raise ApiError(422, "grammar_invalid", "The generated grammar does not pass validation.", entry["errors"])
    return Grammar.from_dict(entry["data"])


def _check_name(name: str, what: str) -> str:
    if not NAME_RE.match(name):
        raise ApiError(422, "invalid_name", f"{what} name must match {NAME_RE.pattern}")
    return name


def _load_seed(name: str) -> Dict[str, Any]:
    p = A.SEEDS / f"{_check_name(name, 'seed')}.json"
    if not p.exists():
        raise ApiError(404, "seed_missing", f"seeds/{name}.json does not exist.")
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ApiError(422, "seed_invalid", f"seeds/{name}.json is not valid JSON: {e}")


def _static_line_check(line: str, grammar: Grammar) -> Dict[str, Any]:
    """Compare one command line against the grammar's declared field constraints.
    Static only -- says nothing about how the server will react."""
    issues: List[str] = []
    if line.endswith("\n"):
        issues.append("non-CRLF line terminator (bare LF)")
    body = line.rstrip("\r\n")
    parts = body.split(" ")
    verb, args = parts[0], parts[1:]
    spec = grammar.get_command(verb)
    if not spec:
        issues.append(f"verb '{verb[:24]}' is not in the grammar")
    else:
        fields = list(spec.get("fields", {}).items())
        required = [f for f, s in fields if s.get("required")]
        if len(args) > len(fields):
            issues.append(f"{len(args)} argument(s); grammar declares {len(fields)}")
        if len(args) < len(required):
            issues.append(f"missing required field(s): {', '.join(required[len(args):])}")
        for (fname, fspec), val in zip(fields, args):
            t = fspec.get("type")
            if t == "string":
                lo, hi = fspec.get("min_length"), fspec.get("max_length")
                if hi is not None and len(val) > hi:
                    issues.append(f"{fname}: length {len(val)} > max_length {hi}")
                if lo is not None and len(val) < lo:
                    issues.append(f"{fname}: length {len(val)} < min_length {lo}")
            elif t == "enum" and val not in fspec.get("values", []):
                issues.append(f"{fname}: '{val[:16]}' not in enum {fspec.get('values')}")
            elif t == "int" and not val.isdigit():
                issues.append(f"{fname}: '{val[:16]}' is not an integer")
    return {"verb": verb[:32], "length": len(line), "conforms": not issues, "issues": issues}


def _state_walk(lines: List[str], grammar: Grammar) -> List[Dict[str, Any]]:
    """Walk the FTP state machine over a sequence, assuming each legal command
    receives its first transition-causing success code (same assumption the
    seed generator makes). Shows where a mutated sequence becomes state-illegal."""
    sm = FTPStateMachine(grammar)
    out = []
    for line in lines:
        verb = line.strip().split(" ", 1)[0].upper()
        before = sm.get_current_state()
        legal = sm.can_execute(verb)
        code = None
        if legal:
            spec = grammar.get_command(verb) or {}
            tr = grammar.transitions(verb)
            codes = spec.get("success_codes", [])
            code = next((c for c in codes if c in tr), codes[0] if codes else None)
        sm.apply(verb, code)
        out.append({"state_before": before, "legal": legal, "assumed_code": code, "state_after": sm.get_current_state()})
    return out


def _clip(s: Optional[str], n: int = 4096) -> Optional[str]:
    if s is None or len(s) <= n:
        return s
    return s[:n] + f"... [{len(s) - n} more chars]"


# ------------------------------------------------------------------ health
@app.get("/api/health")
def health():
    try:
        import matplotlib  # noqa: F401
        mpl = True
    except Exception:
        mpl = False
    try:
        import anthropic  # noqa: F401
        sdk = True
    except Exception:
        sdk = False
    act = runs.active()
    return {
        "status": "ok",
        "time": time.time(),
        "python": platform.python_version(),
        "platform": platform.system(),
        "sut": {"host": safety.SUT_HOST, "port": safety.SUT_PORT, "reachable": _sut_up()},
        "llm": {"sdk_installed": sdk, "api_key_configured": safety.llm_key_configured()},
        "matplotlib": mpl,
        "active_run": act.to_dict() if act else None,
    }


@app.get("/api/config")
def config():
    return {
        "target": {"host": safety.SUT_HOST, "port": safety.SUT_PORT, "overridable": False},
        "limits": {"min_iterations": 1, "max_iterations": safety.MAX_LIVE_ITERATIONS,
                   "min_plateau_window": 5, "max_plateau_window": safety.MAX_PLATEAU_WINDOW},
        "modes": [
            {"id": "demo", "label": "Offline Demo", "live": False,
             "cli": "python -m src.main --demo",
             "description": "Full pipeline on LOCAL FIXTURES. Never opens a socket; responses are canned."},
            {"id": "protofuzz", "label": "Grammar-guided Live Fuzzing", "live": True,
             "cli": "python -m src.main --run --iterations N",
             "description": "Grammar-aware mutations sent to the real vsftpd SUT on 127.0.0.1:2121."},
            {"id": "baseline", "label": "Random-Mutation Baseline", "live": True,
             "cli": "python -m src.main --baseline --iterations N",
             "description": "Grammar-unaware random byte edits, same seed/harness/SUT, for comparison."},
        ],
    }


# ------------------------------------------------------------------ grammar
@app.get("/api/grammar")
def grammar():
    rfc = [{"path": A.rel(p), "size": p.stat().st_size} for p in sorted((safety.PROJECT_ROOT / "data").glob("*.txt"))]
    return {"grammars": A.grammars(), "rfc_inputs": rfc,
            "note": "Runs started with 'Use Claude grammar' call extract_grammar(): cache -> Claude -> fallback. "
                    "Without it, runs pass --no-llm and use the committed fallback grammar."}


STRATEGY_DOCS = {
    "empty_field": "Replaces the first argument with an empty string (keeps the separator).",
    "max_length": "Replaces the first argument with 'A' x max_length (exactly at the grammar bound).",
    "oversized_field": "Replaces the first argument with 'A' x (max_length x 64 + 1).",
    "boundary_values": "Replaces the first argument with a single space character.",
    "special_characters": "Replaces the first argument with shell/format metacharacters (%n%s;|&`$...).",
    "missing_argument": "Drops all arguments, leaving only the verb.",
    "extra_argument": "Appends three unexpected tokens: EXTRA ARGS HERE.",
    "invalid_but_close_value": "Near-miss value: 'Z' for enums, 'anonymou' / 'almost' for strings.",
    "malformed_numeric_field": "Replaces the first argument with the mixed token '12abc34'.",
    "line_ending_mutation": "Appends a bare LF so the line is sent without CRLF.",
    "repeated_command": "Duplicates one randomly chosen command in place.",
    "command_reorder": "Swaps two randomly chosen commands, breaking the expected state order.",
}


@app.get("/api/strategies")
def strategies():
    out = [{"name": n, "scope": "field", "engine": "grammar", "description": STRATEGY_DOCS.get(n, "")}
           for n in S.FIELD_STRATEGIES]
    out += [{"name": n, "scope": "sequence", "engine": "grammar", "description": STRATEGY_DOCS.get(n, "")}
            for n in S.SEQUENCE_STRATEGIES]
    out.append({"name": "random_bytes", "scope": "field", "engine": "baseline",
                "description": "Baseline only: one random flip/insert/delete/truncate/extend on one line "
                               "(src/baseline/random_mutator.py)."})
    return {"strategies": out, "source": "src/mutation/strategies.py, src/baseline/random_mutator.py"}


# ------------------------------------------------------------------ seeds
class SeedRequest(Strict):
    name: str = Field("seed_001", min_length=1, max_length=64)
    grammar: Literal["fallback", "generated"] = "fallback"
    save: bool = True


@app.get("/api/seeds")
def list_seeds():
    return {"seeds": A.list_json_dir(A.SEEDS)}


@app.get("/api/seeds/{name}")
def get_seed(name: str):
    return {"name": name, "seed": _load_seed(name)}


@app.post("/api/seeds")
def create_seed(req: SeedRequest):
    _check_name(req.name, "seed")
    g = _load_grammar(req.grammar)
    seed = generate_seed(g, seed_id=req.name)
    path = None
    if req.save:
        path = A.rel(save_seed(seed, A.SEEDS / f"{req.name}.json"))
    return {"seed": seed, "grammar": req.grammar, "saved_to": path}


# ------------------------------------------------------------------ mutations
class MutationRequest(Strict):
    seed: Optional[str] = Field(None, description="name of a file in seeds/; omitted = fresh seed")
    engine: Literal["grammar", "baseline"] = "grammar"
    strategy: Optional[str] = None
    rng: int = Field(0, ge=0, le=2**31 - 1)
    grammar: Literal["fallback", "generated"] = "fallback"
    save_as: Optional[str] = Field(None, max_length=64)


def _build_mutation(req: "MutationRequest"):
    g = _load_grammar(req.grammar)
    seed = _load_seed(req.seed) if req.seed else generate_seed(g)
    if req.engine == "baseline":
        mut = mutate_seed_random(seed, rng_seed=req.rng)
        mut_obj, d = mut, mut.to_dict()
    else:
        if req.strategy and req.strategy not in S.FIELD_STRATEGIES and req.strategy not in S.SEQUENCE_STRATEGIES:
            raise ApiError(422, "unknown_strategy", f"'{req.strategy}' is not defined in src/mutation/strategies.py")
        mut_obj = mutate_seed(seed, g, rng_seed=req.rng, force_strategy=req.strategy)
        d = mut_obj.to_dict()
    return g, seed, mut_obj, d


@app.post("/api/mutations")
def create_mutation(req: MutationRequest):
    g, seed, mut_obj, d = _build_mutation(req)
    saved = None
    if req.save_as:
        _check_name(req.save_as, "mutation")
        out = A.MUTATIONS / f"{req.save_as}.json"
        if req.engine == "grammar":
            saved = A.rel(save_mutation(mut_obj, out))
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(d, indent=2), encoding="utf-8")
            saved = A.rel(out)
    forced_fallback = bool(req.strategy) and req.engine == "grammar" and d["strategy"] != req.strategy
    return {
        "seed_id": seed.get("id"),
        "seed": seed,
        "engine": req.engine,
        "rng": req.rng,
        "requested_strategy": req.strategy,
        "strategy_fell_back": forced_fallback,
        "mutation": {**d, "original": _clip(d.get("original")), "mutated": _clip(d.get("mutated")),
                     "original_sequence": [_clip(x) for x in d["original_sequence"]],
                     "mutated_sequence": [_clip(x) for x in d["mutated_sequence"]]},
        "lengths": {"original": [len(x) for x in d["original_sequence"]],
                    "mutated": [len(x) for x in d["mutated_sequence"]]},
        "static_checks": [_static_line_check(x, g) for x in d["mutated_sequence"]],
        "state_walk": _state_walk(d["mutated_sequence"], g),
        "saved_to": saved,
    }


@app.get("/api/mutations")
def list_mutations():
    return {"mutations": A.list_json_dir(A.MUTATIONS)}


class ExecuteRequest(MutationRequest):
    confirm: bool = False


@app.post("/api/sut/execute")
def execute_on_sut(req: ExecuteRequest):
    """Send ONE server-generated mutated sequence to the fixed local SUT.
    Clients never supply raw bytes -- only seed/strategy/rng selectors."""
    if not req.confirm:
        raise ApiError(400, "confirmation_required", "Set confirm=true to send test traffic to the local SUT.")
    if not runs.try_exclusive():
        raise ApiError(409, "busy", "An experiment is running; wait for it to finish.")
    try:
        _require_sut()
        from src.harness.runner import run_sequence
        from src.triage import crash_detector
        g, seed, _m, d = _build_mutation(req)
        result = run_sequence(d["mutated_sequence"], g, safety.SUT_HOST, safety.SUT_PORT,
                              seed_id=seed.get("id", "seed"))
        rd = result.to_dict()
        kind = crash_detector.classify(rd, safety.SUT_HOST, safety.SUT_PORT)
        for s in rd["steps"]:
            s["raw_sent"] = _clip(s["raw_sent"], 512)
        return {"target": f"{safety.SUT_HOST}:{safety.SUT_PORT}", "strategy": d["strategy"],
                "result": rd, "classification": kind,
                "note": "Single ad-hoc execution; crash artifacts are only captured during --run/--baseline."}
    finally:
        runs.release_exclusive()


# ------------------------------------------------------------------ runs
class RunRequest(Strict):
    mode: Literal["demo", "protofuzz", "baseline"]
    iterations: int = Field(100, ge=1, le=safety.MAX_LIVE_ITERATIONS)
    rng: int = Field(0, ge=0, le=2**31 - 1)
    use_llm: bool = False
    llm_feedback: bool = False
    plateau_window: int = Field(50, ge=5, le=safety.MAX_PLATEAU_WINDOW)
    confirm_live: bool = False


@app.post("/api/runs", status_code=201)
def create_run(req: RunRequest):
    if req.mode != "demo":
        if not req.confirm_live:
            raise ApiError(400, "confirmation_required",
                           "Live modes send test traffic to the local SUT; set confirm_live=true.")
        if runs.active():
            raise ApiError(409, "busy", f"Run {runs.active().id} is still active.")
        _require_sut()
    try:
        run = runs.start(req.mode, req.iterations, req.rng, req.use_llm, req.llm_feedback, req.plateau_window)
    except Busy as e:
        raise ApiError(409, "busy", str(e))
    except safety.UnsafeCommand as e:
        raise ApiError(400, "unsafe_command", str(e))
    return {"run": run.to_dict()}


@app.get("/api/runs")
def list_runs():
    return {"runs": [r.to_dict() for r in runs.list()]}


def _get_run(run_id: str):
    run = runs.get(run_id)
    if run is None:
        raise ApiError(404, "run_missing", f"No run with id {run_id}.")
    return run


@app.get("/api/runs/{run_id}")
def get_run(run_id: str):
    run = _get_run(run_id)
    ev = runs.read_events(run_id, after=0, limit=0)
    return {"run": run.to_dict(), "events_total": ev["total"], "terminal": run.status in TERMINAL}


@app.get("/api/runs/{run_id}/log")
def get_run_log(run_id: str, offset: int = Query(0, ge=0)):
    _get_run(run_id)
    return runs.read_log(run_id, offset)


@app.get("/api/runs/{run_id}/events")
def get_run_events(run_id: str, after: int = Query(0, ge=0), limit: int = Query(200, ge=0, le=5000),
                   steps: bool = True):
    _get_run(run_id)
    data = runs.read_events(run_id, after, limit, include_steps=steps)
    for ev in data["events"]:
        for k in ("original", "mutated"):
            ev[k] = _clip(ev.get(k), 512)
        for s in ev.get("steps", []) or []:
            s["raw_sent"] = _clip(s.get("raw_sent"), 512)
    return data


@app.get("/api/runs/{run_id}/results")
def get_run_results(run_id: str):
    run = _get_run(run_id)
    res = runs.read_results(run_id)
    if res is None:
        raise ApiError(404, "results_missing", f"Run {run_id} ({run.status}) has no results file.")
    return {"run": run.to_dict(), "results": res}


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: str):
    _get_run(run_id)
    return {"run": runs.cancel(run_id).to_dict()}


# ------------------------------------------------------------------ results
@app.get("/api/results")
def results():
    cli = []
    for r in A.cli_results():
        if "data" in r:
            cli.append({"path": r["path"], "modified_at": r["modified_at"], "mode": r["mode"],
                        "summary": summarize_results(r["data"])})
        else:
            cli.append(r)
    return {"cli_results": cli, "exports": A.export_files(), "runs": [r.to_dict() for r in runs.list()]}


@app.post("/api/results/export")
def export_results():
    argv = safety.python_module_argv("src.main", "--results")
    try:
        p = subprocess.run(argv, cwd=str(safety.PROJECT_ROOT), env=safety.child_env(),
                           capture_output=True, text=True, timeout=120, encoding="utf-8", errors="replace")
    except subprocess.TimeoutExpired:
        raise ApiError(504, "timeout", "Results export exceeded 120 s.")
    return {"exit_code": p.returncode, "output": (p.stdout + p.stderr).strip(), "files": A.export_files(),
            "command": "python -m src.main --results"}


# ------------------------------------------------------------------ evaluation
@app.get("/api/evaluation/datasets")
def eval_datasets():
    out = []
    for r in runs.list():
        if r.mode != "demo" and r.has_results:
            out.append({"key": f"run:{r.id}", "source": "dashboard_run", "mode": r.mode, "run": r.to_dict(),
                        "has_events": (runs.run_dir(r.id) / "progress.jsonl").exists()})
    for c in A.cli_results():
        if "data" in c:
            out.append({"key": f"cli:{c['mode']}", "source": "cli_file", "mode": c["mode"], "path": c["path"],
                        "modified_at": c["modified_at"], "has_events": False,
                        "summary": summarize_results(c["data"])})
    return {"datasets": out}


@app.get("/api/evaluation/datasets/{key}")
def eval_dataset(key: str):
    kind, _, ident = key.partition(":")
    if kind == "run":
        run = _get_run(ident)
        res = runs.read_results(ident)
        if res is None:
            raise ApiError(404, "results_missing", f"Run {ident} has no results.")
        ev = runs.read_events(ident, 0, 100000, include_steps=False)["events"]
        for e in ev:
            e.pop("original", None); e.pop("mutated", None)
        return {"key": key, "run": run.to_dict(), "results": res, "events": ev}
    if kind == "cli" and ident in ("protofuzz", "baseline"):
        match = [c for c in A.cli_results() if c.get("mode") == ident and "data" in c]
        if not match:
            raise ApiError(404, "results_missing", f"results/results_{ident}.json not found.")
        return {"key": key, "run": None, "path": match[0]["path"], "modified_at": match[0]["modified_at"],
                "results": match[0]["data"], "events": []}
    raise ApiError(404, "dataset_missing", f"Unknown dataset {key}.")


# ------------------------------------------------------------------ crashes
@app.get("/api/crashes")
def crashes():
    return {"crashes": A.list_crashes()}


@app.get("/api/crashes/{crash_id}")
def crash(crash_id: str):
    d = A.crash_detail(crash_id)
    if d is None:
        raise ApiError(404, "crash_missing", f"No crash directory {crash_id}.")
    return d


class ReplayRequest(Strict):
    confirm: bool = False


@app.post("/api/crashes/{crash_id}/replay")
def replay(crash_id: str, req: ReplayRequest):
    if A.crash_detail(crash_id) is None:
        raise ApiError(404, "crash_missing", f"No crash directory {crash_id}.")
    if not req.confirm:
        raise ApiError(400, "confirmation_required", "Set confirm=true to replay against the local SUT.")
    if not runs.try_exclusive():
        raise ApiError(409, "busy", "An experiment is running; wait for it to finish.")
    try:
        _require_sut()
        rel = f"crashes/{crash_id}"
        out = []
        codes = []
        for module in ("src.triage.replay", "src.triage.reporter"):
            argv = safety.python_module_argv(module, rel)
            try:
                p = subprocess.run(argv, cwd=str(safety.PROJECT_ROOT), env=safety.child_env(),
                                   capture_output=True, text=True, timeout=120, encoding="utf-8", errors="replace")
            except subprocess.TimeoutExpired:
                raise ApiError(504, "timeout", f"{module} exceeded 120 s.")
            out.append(f"$ python -m {module} {rel}\n{(p.stdout + p.stderr).strip()}")
            codes.append(p.returncode)
        detail = A.crash_detail(crash_id)
        # Trust replay.py's own record, and only when it actually reached its result stage.
        reproduced = None
        if "REPLAY RESULT" in out[0] and "Traceback" not in out[0] and codes[0] in (0, 1):
            reproduced = (detail or {}).get("metadata", {}).get("reproduced")
        return {"reproduced": reproduced, "exit_code": codes[0], "output": "\n\n".join(out), "crash": detail}
    finally:
        runs.release_exclusive()


# ------------------------------------------------------------------ artifacts
@app.get("/api/artifacts")
def artifact(path: str = Query(..., max_length=300), download: bool = False):
    p = A.safe_artifact_path(path)
    if p is None:
        raise ApiError(404, "artifact_missing", "Artifact not found or not an allowed artifact type/location.")
    media = {".png": "image/png", ".csv": "text/csv", ".json": "application/json",
             ".md": "text/markdown", ".txt": "text/plain", ".log": "text/plain",
             ".jsonl": "application/x-ndjson"}.get(p.suffix.lower(), "application/octet-stream")
    headers = {"Cache-Control": "no-store"}
    return FileResponse(p, media_type=media, headers=headers,
                        filename=p.name if download else None,
                        content_disposition_type="attachment" if download else "inline")


# ------------------------------------------------------------------ static UI
_DIST = safety.PROJECT_ROOT / "frontend" / "dist"
if _DIST.exists():
    from fastapi.staticfiles import StaticFiles

    app.mount("/assets", StaticFiles(directory=_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise ApiError(404, "not_found", "Unknown API route.")
        candidate = (_DIST / full_path).resolve()
        if full_path and candidate.is_file() and _DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(_DIST / "index.html")
