# Architecture

## System architecture

The closed loop is:

```
RFC 959
   -> [grammar/extractor.py]  Claude extracts JSON grammar  (LLM-driven module)
   -> [grammar/validator.py]  validate  (safety boundary: LLM output is checked)
   -> [grammar/grammar.py]    in-memory grammar
   -> [state/ftp_state.py]    FTP state machine
   -> [seeds/generator.py]    state-valid seed sequence
   -> [mutation/mutator.py + strategies.py]  grammar-aware mutation
   -> [harness/ftp_client.py + runner.py]    deliver to SUT
   -> vsftpd (isolated, 127.0.0.1:2121)
   -> [harness/monitor.py]    classify outcome
   -> [feedback/progress.py]  progress signal
   -> [feedback/plateau.py]   plateau detection
   -> [feedback/llm_feedback.py]  Claude suggests new seeds/ideas (validated)
   -> [triage/crash_detector.py -> replay.py -> reporter.py]  capture/confirm/report
   -> [baseline/random_mutator.py]  comparison baseline
```

## Module responsibilities

| Module | File | Responsibility | Input | Output |
|---|---|---|---|---|
| Grammar model | `src/grammar/grammar.py` | load + access grammar | JSON file/dict | `Grammar` object |
| Grammar validator | `src/grammar/validator.py` | reject malformed grammar | grammar dict | error list |
| Grammar extractor | `src/grammar/extractor.py` | RFC -> Claude -> JSON, fallback | RFC text | validated `Grammar` |
| State machine | `src/state/ftp_state.py` | legal command + transitions | grammar | current state |
| Seed generator | `src/seeds/generator.py` | valid FTP sequence | grammar + FSM | seed JSON |
| Mutation strategies | `src/mutation/strategies.py` | 12 grammar-aware mutations | command line | mutated line |
| Mutator | `src/mutation/mutator.py` | apply one mutation + provenance | seed | `Mutation` |
| FTP client | `src/harness/ftp_client.py` | socket control + data channel | host/port | `FTPResponse` |
| Runner | `src/harness/runner.py` | run a sequence, record steps | seq + grammar | `RunResult` |
| Monitor | `src/harness/monitor.py` | classify outcome / liveness | exception/outcome | `Outcome` |
| Progress | `src/feedback/progress.py` | code/state/log diversity | run results | per-test deltas |
| Plateau | `src/feedback/plateau.py` | detect stalled progress | progress deltas | bool |
| LLM feedback | `src/feedback/llm_feedback.py` | Claude plateau recovery | state/progress | validated JSON |
| Crash detector | `src/triage/crash_detector.py` | candidate + artifact capture | run result | crash dir |
| Replay | `src/triage/replay.py` | confirm reproducibility | crash dir | bool |
| Reporter | `src/triage/reporter.py` | Markdown crash report | crash dir | report .md |
| Baseline | `src/baseline/random_mutator.py` | random mutation control | seed | mutation |
| Orchestrator | `src/main.py` | demo + fuzz loop + export | CLI | results |

## Key design rule

The LLM only produces the grammar (`extractor.py`) and plateau suggestions
(`llm_feedback.py`). Both outputs pass through validators before any other
module trusts them. The fuzzer core is deterministic Python and stays in
control — the LLM never drives the harness directly.
