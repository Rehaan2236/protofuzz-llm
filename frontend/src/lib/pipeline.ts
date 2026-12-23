// Stages of the PROTOFUZZ-LLM architecture (proposal Figure 1 + docs/ARCHITECTURE.md).

export type StageId =
  | "rfc" | "llm" | "validate" | "fsm" | "seed" | "mutate"
  | "harness" | "sut" | "progress" | "plateau" | "crash" | "report";

export interface Stage {
  id: StageId;
  n: number;
  title: string;
  short: string; // label that fits a diagram node
  module: string;
  summary: string;
  detail: string;
  inputs: string;
  outputs: string;
}

export const STAGES: Stage[] = [
  {
    id: "rfc", n: 1, title: "RFC 959 Input", short: "RFC 959 Input", module: "data/sample_rfc.txt",
    summary: "FTP specification text fed to the extractor.",
    detail: "The extractor reads up to 60 000 characters of RFC text. The repository ships an excerpt (data/sample_rfc.txt); the full rfc959.txt can be dropped into data/ and passed with --rfc.",
    inputs: "RFC 959 text", outputs: "prompt context",
  },
  {
    id: "llm", n: 2, title: "LLM Grammar Extraction", short: "LLM Grammar Extraction", module: "src/grammar/extractor.py",
    summary: "Claude turns RFC prose into a strict JSON grammar.",
    detail: "Prompts Claude for the MVP command subset (USER, PASS, SYST, PWD, TYPE, PASV, LIST, QUIT) as strict JSON. Retries on malformed output; on any failure (no key, no SDK, API error) it falls back to the committed hand-written grammar.",
    inputs: "RFC text, ANTHROPIC_API_KEY", outputs: "ftp_grammar.generated.json (+ .cache)",
  },
  {
    id: "validate", n: 3, title: "Grammar Validation", short: "Grammar Validation", module: "src/grammar/validator.py",
    summary: "Safety boundary: LLM output is checked before use.",
    detail: "Checks required top-level keys, declared states, field types (string/int/enum), enum values, length ranges and that every transition is a 3-digit code targeting a declared state. Invalid grammar is rejected and the fallback is used.",
    inputs: "grammar dict", outputs: "error list (empty = valid)",
  },
  {
    id: "fsm", n: 4, title: "FTP State Machine", short: "FTP State Machine", module: "src/state/ftp_state.py",
    summary: "Tracks CONNECTED → AUTHENTICATED → TRANSFER.",
    detail: "Decides which commands are legal in the current state and advances on the server's reply code using the grammar's transition table. Unknown codes leave the state unchanged.",
    inputs: "grammar, reply codes", outputs: "current state, states reached",
  },
  {
    id: "seed", n: 5, title: "Seed Generation", short: "Seed Generation", module: "src/seeds/generator.py",
    summary: "State-valid happy-path command sequence.",
    detail: "Walks the canonical plan, emitting only commands legal in the current state and rendering them with the grammar's default field values. Deterministic and offline.",
    inputs: "grammar + state machine", outputs: "seeds/seed_*.json",
  },
  {
    id: "mutate", n: 6, title: "Grammar-Aware Mutation", short: "Grammar-Aware Mutation", module: "src/mutation/",
    summary: "10 field-level + 2 sequence-level strategies.",
    detail: "Applies exactly one mutation per test case that keeps the packet structurally close to valid but semantically abnormal, recording strategy, target index, state, original and mutated lines. Reproducible from an RNG seed.",
    inputs: "seed, grammar, rng", outputs: "Mutation (with provenance)",
  },
  {
    id: "harness", n: 7, title: "Fuzzing Harness", short: "Fuzzing Harness", module: "src/harness/runner.py · ftp_client.py",
    summary: "Socket FTP client delivers each sequence.",
    detail: "Plain TCP control channel with multiline replies and PASV/LIST data transfers so the happy path does not look like a hang. Records every command, reply code, raw reply and state transition.",
    inputs: "mutated sequence", outputs: "RunResult (steps, outcome)",
  },
  {
    id: "sut", n: 8, title: "Isolated vsftpd Server", short: "Isolated vsftpd Server", module: "config/vsftpd.conf",
    summary: "SUT on 127.0.0.1:2121 inside WSL2.",
    detail: "Loopback-only, anonymous, read-only (write_enable=NO), chrooted to /srv/ftp. The dashboard API refuses any other target.",
    inputs: "FTP commands", outputs: "replies / disconnects / silence",
  },
  {
    id: "progress", n: 9, title: "Progress-Signal Monitoring", short: "Progress Monitoring", module: "src/feedback/progress.py · harness/monitor.py",
    summary: "New reply codes / states / log lines per test.",
    detail: "For each test case counts newly seen response codes, protocol states and (when supplied) server log lines. The harness monitor classifies outcomes: NORMAL, TIMEOUT, CONNECTION_CLOSED/RESET, SERVER_UNAVAILABLE.",
    inputs: "RunResult", outputs: "per-test deltas, totals",
  },
  {
    id: "plateau", n: 10, title: "Plateau Detection & LLM Feedback", short: "Plateau → LLM Feedback", module: "src/feedback/plateau.py · llm_feedback.py",
    summary: "No new signal for N tests → ask Claude.",
    detail: "Declares a plateau after `window` consecutive tests with no new signal (protofuzz mode only). With --llm-feedback, Claude is asked for new seeds/strategies and its JSON is validated. In the current main loop the validated suggestion is counted as an API call but not yet injected into the seed pool.",
    inputs: "progress deltas", outputs: "plateau flag, validated suggestions",
  },
  {
    id: "crash", n: 11, title: "Crash Detection & Replay", short: "Crash Detect & Replay", module: "src/triage/crash_detector.py · replay.py",
    summary: "Candidates captured, replayed to confirm.",
    detail: "Abnormal outcome + server unreachable afterwards = crash candidate (artifacts saved to crashes/crash_NNN); timeout with server alive = hang candidate (counted). Replay resends the exact sequence and records whether the abnormal outcome reproduces.",
    inputs: "RunResult + Mutation", outputs: "crashes/crash_NNN/, reproduced flag",
  },
  {
    id: "report", n: 12, title: "Reports & Benchmark Evaluation", short: "Reports & Benchmarks", module: "src/results.py · triage/reporter.py · baseline/",
    summary: "Results JSON/CSV/graphs vs random baseline.",
    detail: "Each live run writes results/results_<mode>.json; --results exports results.csv, results.json and two PNG graphs. The random baseline reuses the same seed, harness and SUT with grammar-unaware byte edits.",
    inputs: "RunStats", outputs: "results/*.json|csv|png, reports/crash_*.md",
  },
];
