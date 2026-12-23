# Testing

## Layout

```
tests/                       unit tests (no server required)
tests/fixtures/              UNIT TEST FIXTURE data (deterministic fake replies)
tests/integration/           live tests; auto-SKIP when vsftpd is unavailable
```

## Run

```bash
pytest           # quiet
pytest -v        # verbose
pytest -m "not integration"     # unit tests only (explicit)
pytest tests/integration -v     # live tests (need the SUT running)
```

## What the unit tests cover (server-free)

| Area | Test file |
|---|---|
| grammar loading / accessors | `test_grammar.py` |
| grammar validation + rejection of bad grammar | `test_validator.py` |
| state transitions + illegal-command detection | `test_state_machine.py` |
| seed generation is state-valid | `test_seeds.py` |
| each mutation strategy + provenance + determinism | `test_mutation.py` |
| FTP multiline response parsing (fake socket) | `test_ftp_client.py` |
| parsing against UNIT TEST FIXTURE replies | `test_fixture_parsing.py` |
| progress signal new/zero deltas | `test_progress.py` |
| plateau detection window + reset | `test_plateau.py` |
| crash/hang classification | `test_crash_detector.py` |

## Integration tests (need a live SUT)

`tests/integration/test_vsftpd_connectivity.py` and `test_harness.py` connect to
`127.0.0.1:2121`. Without the SUT they SKIP with:
`SKIPPED: Live vsftpd integration environment is not available.`

## Last executed result (in the build container, no WSL/vsftpd)

```
25 passed, 2 skipped
```

The 2 skipped are the integration tests (no live vsftpd in the build
environment). They are implemented and ready to run on your WSL2 machine.

## Live runs (WSL2 + vsftpd)

The live fuzz loops (`--run`, `--baseline`) were run on 15 October 2026 against
`127.0.0.1:2121`, with 1,000 test cases per mode. Both used `--no-llm` and made
0 API calls. Neither run produced a crash candidate.

## Not yet done

- crash capture and replay against vsftpd (no crash candidates so far)
- server-log collection and GDB/core-dump triage
