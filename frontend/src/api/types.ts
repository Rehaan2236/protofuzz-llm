// Typed models mirroring api/server.py responses.

export type Mode = "demo" | "protofuzz" | "baseline";
export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "timeout" | "interrupted";

export interface Health {
  status: string;
  time: number;
  python: string;
  platform: string;
  sut: { host: string; port: number; reachable: boolean };
  llm: { sdk_installed: boolean; api_key_configured: boolean };
  matplotlib: boolean;
  active_run: Run | null;
}

export interface ModeInfo { id: Mode; label: string; live: boolean; cli: string; description: string }
export interface Config {
  target: { host: string; port: number; overridable: boolean };
  limits: { min_iterations: number; max_iterations: number; min_plateau_window: number; max_plateau_window: number };
  modes: ModeInfo[];
}

export interface DemoSummary {
  fixture: boolean;
  commands?: string[];
  seed: { state: string; raw: string }[];
  mutation?: { strategy: string; state: string | null; target_index: number };
  banner: string | null;
  exchanges: { sent: string; response: string; code: string; state_after: string }[];
  progress?: { new_codes: number; new_states: number; total_codes: number; total_states: number };
  classification?: string;
}

export interface LiveSummary {
  tests_executed: number;
  unique_response_codes: number;
  unique_states: number;
  hangs: number;
  crashes_candidate: number;
  crashes_confirmed: number;
  api_calls: number;
  duration_s: number;
  iterations_per_s: number | null;
}

export interface Run {
  id: string;
  mode: Mode;
  status: RunStatus;
  iterations: number | null;
  rng: number | null;
  use_llm: boolean;
  llm_feedback: boolean;
  plateau_window: number | null;
  target: string | null;
  command: string[];
  pid: number | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  started_ts: number | null;
  duration_s: number | null;
  exit_code: number | null;
  error: string | null;
  cancel_requested: boolean;
  crash_dirs: string[];
  has_results: boolean;
  summary: Partial<DemoSummary & LiveSummary>;
}

export interface Step {
  index: number;
  command: string;
  raw_sent: string;
  response_code: string;
  response_raw: string;
  state_before: string;
  state_after: string;
  timestamp: number;
}

export interface PerTest {
  test: number;
  strategy: string | null;
  state: string | null;
  outcome: string;
  response_codes: string[];
  new_codes: number;
  new_states: number;
  total_codes: number;
  total_states: number;
  duration_s: number;
}

export interface ProgressEvent extends PerTest {
  ts: number;
  target_index?: number;
  original?: string;
  mutated?: string;
  states_reached?: string[];
  steps?: Step[];
  error?: string | null;
  kind?: "crash" | "hang" | null;
  crash_dir?: string | null;
  plateau?: boolean;
  api_calls?: number;
}

export interface Results {
  mode: string;
  tests_executed: number;
  unique_response_codes: string[];
  unique_states: string[];
  hangs: number;
  crashes_candidate: number;
  crashes_confirmed: number;
  api_calls: number;
  duration_s: number;
  per_test: PerTest[];
}

export interface GrammarField {
  type: "string" | "int" | "enum";
  min_length?: number;
  max_length?: number;
  required?: boolean;
  default?: string;
  values?: string[];
}
export interface GrammarCommand {
  syntax: string;
  fields: Record<string, GrammarField>;
  valid_states: string[];
  success_codes?: string[];
  transitions: Record<string, string>;
}
export interface GrammarData {
  protocol: string;
  rfc?: string;
  description?: string;
  terminator: string;
  states: string[];
  commands: Record<string, GrammarCommand>;
}
export interface GrammarEntry {
  path: string;
  exists: boolean;
  provenance: "fallback" | "llm_generated" | "llm_cache";
  description: string;
  modified_at?: string;
  valid?: boolean;
  errors?: string[];
  data?: GrammarData | null;
  stats?: { commands: number; states: number; fields: number; transitions: number; enum_values: number };
}

export interface Strategy { name: string; scope: "field" | "sequence"; engine: "grammar" | "baseline"; description: string }

export interface SeedCommand { command: string; raw: string; state_before: string; state_after: string; assumed_code: string | null }
export interface Seed { id: string; commands: SeedCommand[]; states: string[] }
export interface FileEntry { name: string; path: string; modified_at: string; size: number }

export interface MutationResponse {
  seed_id: string;
  seed: Seed;
  engine: "grammar" | "baseline";
  rng: number;
  requested_strategy: string | null;
  strategy_fell_back: boolean;
  mutation: {
    strategy: string;
    scope: "field" | "sequence";
    target_index: number;
    target: string;
    state: string;
    original: string;
    mutated: string;
    original_sequence: string[];
    mutated_sequence: string[];
  };
  lengths: { original: number[]; mutated: number[] };
  static_checks: { verb: string; length: number; conforms: boolean; issues: string[] }[];
  state_walk: { state_before: string; legal: boolean; assumed_code: string | null; state_after: string }[];
  saved_to: string | null;
}

export interface ExecuteResponse {
  target: string;
  strategy: string;
  classification: "crash" | "hang" | null;
  note: string;
  result: {
    seed_id: string;
    outcome: string;
    steps: Step[];
    response_codes: string[];
    states_reached: string[];
    error: string | null;
    duration_s: number;
  };
}

export interface CrashMeta {
  crash_id?: string;
  timestamp?: string;
  kind?: string;
  outcome?: string;
  error?: string | null;
  seed_id?: string;
  mutation_strategy?: string | null;
  mutation_target_state?: string | null;
  states_reached?: string[];
  response_codes?: string[];
  reproduced?: boolean | null;
  replay_outcome?: string;
}
export interface CrashSummary { id: string; path: string; metadata: CrashMeta; signature: string | null; report: string | null; files: string[] }
export interface CrashDetail {
  id: string;
  path: string;
  metadata: CrashMeta;
  signature: string | null;
  sequence: { seed_id?: string; sequence?: string[]; mutated_sequence?: string[] } | null;
  responses: Step[] | null;
  logs: string | null;
  report_path: string | null;
  report: string | null;
}

export interface ExportFile { path: string; name: string; size: number; modified_at: string }
export interface ResultsOverview {
  cli_results: { path: string; modified_at?: string; mode?: string; summary?: LiveSummary; error?: string }[];
  exports: ExportFile[];
  runs: Run[];
}

export interface Dataset {
  key: string;
  source: "dashboard_run" | "cli_file";
  mode: Mode;
  run?: Run;
  path?: string;
  modified_at?: string;
  has_events: boolean;
  summary?: LiveSummary;
}
export interface DatasetDetail { key: string; run: Run | null; path?: string; modified_at?: string; results: Results; events: ProgressEvent[] }

export interface ApiErrorBody { error: { code: string; message: string; detail?: unknown } }
