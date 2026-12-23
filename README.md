# PROTOFUZZ-LLM

A grammar-based FTP fuzzer that can use an LLM to extract the protocol grammar from RFC text. It targets a local, isolated `vsftpd` server and compares grammar-aware mutation with a random baseline.

![Dashboard overview](docs/screenshots/00_overview.png)

## How it works

1. Claude extracts a JSON grammar from RFC 959 text. If there is no API key, the hand-written `grammar/ftp_grammar.json` is used.
2. A validator checks the grammar before any other module can use it.
3. A state machine and seed generator build valid FTP sessions.
4. One of 12 mutation strategies changes a session while keeping it close to valid.
5. The harness sends it to vsftpd and records response codes, states, hangs and crash candidates.
6. Crash candidates can be replayed and written up as Markdown reports.

The LLM never drives the harness. The fuzzing loop is deterministic Python.

## Quick start (offline, no FTP server)

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r api/requirements.txt
python -m src.main --demo --no-llm
pytest
```

To use Claude for grammar extraction, copy `.env.example` to `.env` and add your key.

## Live fuzzing (WSL2, Ubuntu 22.04)

```bash
bash scripts/setup_wsl.sh
source .venv/bin/activate
bash scripts/start_sut.sh
python scripts/connectivity_test.py
python -m src.main --run --iterations 1000
python -m src.main --baseline --iterations 1000
python -m src.main --results
```

## Dashboard

React + TypeScript frontend with a FastAPI backend. See [docs/DASHBOARD.md](docs/DASHBOARD.md) for setup.

## Results

One recorded run of 1,000 test cases per mode:

| Mode | Unique response codes | States reached | Hang candidates | Crash candidates |
|---|---|---|---|---|
| Random baseline | 13 | 5 | 40 | 0 |
| Grammar-aware | 13 | 5 | 115 | 0 |

Neither mode crashed vsftpd, and both reached the same response codes and states. The grammar-aware mode flagged more hang candidates, but these are timeouts that have not been confirmed as bugs.

## Known limitations

- Plateau suggestions from Claude are counted but not yet fed back into the seed pool.
- Hang candidates are counted but not saved as artifacts.
- The `TRANSFER` state is declared in the grammar but never reached.

## Safety

Only fuzz servers you own. The dashboard is fixed to `127.0.0.1:2121` and does not accept another target. The command line does accept `--host` and `--port`, so keep those local.

## Documentation

[Architecture](docs/ARCHITECTURE.md) | [Methodology](docs/METHODOLOGY.md) | [Dashboard](docs/DASHBOARD.md) | [Testing](docs/TESTING.md)
