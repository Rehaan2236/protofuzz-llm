# PROTOFUZZ-LLM Dashboard

A web console for the existing fuzzer: a React + TypeScript UI (`frontend/`) and a
thin FastAPI adapter (`api/`) that drives the **existing** CLI and Python modules.
It does not re-implement fuzzing, and it shows only data the backend actually wrote.

```
browser ──HTTP──> api/server.py (127.0.0.1:8000)
                    ├─ subprocess: python -m src.main --demo | --run | --baseline | --results
                    ├─ subprocess: python -m src.triage.replay / src.triage.reporter
                    ├─ in-process: validate_grammar, generate_seed, mutate_seed, run_sequence
                    └─ reads: grammar/, results/, crashes/, reports/, seeds/, mutations/
```

## Start it

The API **must run inside WSL2**, next to vsftpd: the SUT binds `127.0.0.1:2121`
inside WSL's network namespace.

### WSL2 (Ubuntu 22.04): recommended

```bash
cd ~/PROTOFUZZ-LLM
source .venv/bin/activate
pip install -r requirements.txt -r api/requirements.txt

# Node.js 18+ (once), e.g. via NodeSource:
#   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
cd frontend && npm install && npm run build && cd ..

bash scripts/start_sut.sh            # only needed for live modes
bash scripts/start_dashboard.sh      # serves API + UI on http://127.0.0.1:8000
```

Open **http://localhost:8000** in a Windows browser. WSL2 forwards localhost
to Windows by default. If it does not, check that `localhostForwarding` is not
disabled in `%UserProfile%\.wslconfig`.

### Development mode (hot reload)

```bash
# terminal 1 (WSL)
uvicorn api.server:app --host 127.0.0.1 --port 8000 --reload
# terminal 2 (WSL, or Windows if the repo is on a Windows path)
cd frontend && npm run dev            # http://localhost:5173, proxies /api -> 127.0.0.1:8000
```

### Windows only (offline demo / UI review, no vsftpd)

```powershell
cd PROTOFUZZ-LLM
py -m venv .venv-win; .\.venv-win\Scripts\Activate.ps1
pip install -r requirements.txt -r api\requirements.txt
cd frontend; npm install; npm run build; cd ..
python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
```

On Windows the offline demo, grammar, seed/mutation preview, results and reports
all work. Live modes stay disabled because vsftpd is not reachable from there.

## What each page does

| Page | Backend calls |
|---|---|
| Overview | `/api/health` (TCP probe of the SUT), run history, crash dirs |
| Control Center | `POST /api/runs` → `python -m src.main --demo/--run/--baseline` in the background; stop = terminate |
| Execution Monitor | tails `results/runs/<id>/run.log` and `progress.jsonl` (live) or reads them after completion (historical) |
| Architecture | the proposal's Figure 1. A stage shows "executing" only while a live run is writing per-test records; otherwise its status comes from artifacts on disk |
| Grammar Explorer | `grammar/ftp_grammar.json` (+ generated/cache if present) through `validate_grammar` |
| Seeds & Mutations | `generate_seed`, `mutate_seed`, `mutate_seed_random`; optional single execution via `run_sequence` |
| Evaluation | `results.json` of dashboard runs (+ `progress.jsonl`) or the CLI's `results/results_<mode>.json` |
| Crash Triage | `crashes/crash_NNN/`, `reports/crash_NNN.md`; replay = `python -m src.triage.replay` then `src.triage.reporter` |
| Results & Reports | `python -m src.main --results`; download JSON/CSV/PNG/MD |

## Network-safety enforcement (server-side)

* The target is the constant `127.0.0.1:2121` in `api/safety.py`. No endpoint accepts a host or port.
* Every request model sets `extra="forbid"`, so a `host`/`port`/`target` field is rejected with 422.
* CLI argument arrays are checked to contain no `--host`/`--port`. Subprocesses use argument arrays, never a shell string.
* Child processes get `PROTOFUZZ_HOST=127.0.0.1` and `PROTOFUZZ_PORT=2121` forced. python-dotenv does not override them, so `.env` cannot redirect the fuzzer.
* Single-execution and replay endpoints accept only selectors (seed/strategy/rng or a crash id). The browser never sends raw bytes.
* Live modes require `confirm_live=true`, a reachable SUT, and no other active run. Only one experiment runs at a time.
* The API listens on 127.0.0.1 only. The API key is never returned (health reports only a boolean).
* Artifact downloads are limited to `results/ reports/ crashes/ seeds/ mutations/` and known file types (path traversal is blocked).

## Backend change

One opt-in flag was added to `src/main.py`: `--progress-file PATH`. When set,
`--run`/`--baseline` append one JSON line per test case (the existing `per_test`
record plus timestamp, mutation, steps, `states_reached`, error, classification
and plateau flag). Without the flag, behaviour and output are unchanged. This
is what enables live progress and per-sequence state-reach metrics.

## Known limitations (honest list)

* The CLI writes `results_<mode>.json` only when a run finishes, so a stopped run has no results. Live progress comes from `--progress-file`.
* The CLI overwrites `results/results_<mode>.json` on every run. The API keeps a per-run copy in `results/runs/<id>/`.
* No server log lines or stack traces are captured by the backend. Those metrics are shown as "not collected".
* `crashes_confirmed` in results JSON is never updated by `replay.py` (it updates crash `metadata.json`). The dashboard reads reproducibility from metadata.
* Plateau feedback: a successful Claude call is counted, but its suggestions are not injected into the seed pool (`src/main.py`).
* The grammar declares a `TRANSFER` state, but no transition targets it, so it is never reached.
* Hang candidates are counted but not captured as artifacts.
* The runner's `server_up_after=` note and the crash detector each probe liveness at a slightly different moment, so they can disagree for a briefly restarting server.
* Pre-existing: `tests/integration/test_harness.py::test_valid_seed_runs_clean` asserts `outcome == "OK"`, but the runner reports `"NORMAL"`, so it will fail once vsftpd is running.
* The dashboard cannot start, stop or reset vsftpd (that needs sudo). Use `scripts/start_sut.sh` / `reset_sut.sh`.
