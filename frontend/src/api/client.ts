import type {
  ApiErrorBody, Config, CrashDetail, CrashSummary, Dataset, DatasetDetail, ExecuteResponse, ExportFile,
  FileEntry, GrammarEntry, Health, Mode, MutationResponse, ProgressEvent, ResultsOverview, Run, Seed, Strategy,
} from "./types";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public detail?: unknown) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "network", "API unreachable. Is `uvicorn api.server:app` running on 127.0.0.1:8000?");
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // proxy error pages are not JSON
  }
  if (!res.ok) {
    const e = (body as ApiErrorBody | null)?.error;
    if (e) throw new ApiError(res.status, e.code, e.message, e.detail);
    if (res.status === 502 || res.status === 504 || res.status === 500)
      throw new ApiError(0, "network", "API unreachable. Is `uvicorn api.server:app` running on 127.0.0.1:8000?");
    throw new ApiError(res.status, "http_error", `HTTP ${res.status}`);
  }
  return body as T;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  config: () => request<Config>("/api/config"),
  grammar: () => request<{ grammars: GrammarEntry[]; rfc_inputs: { path: string; size: number }[]; note: string }>("/api/grammar"),
  strategies: () => request<{ strategies: Strategy[]; source: string }>("/api/strategies"),

  seeds: () => request<{ seeds: FileEntry[] }>("/api/seeds"),
  seed: (name: string) => request<{ name: string; seed: Seed }>(`/api/seeds/${encodeURIComponent(name)}`),
  createSeed: (b: { name: string; grammar: "fallback" | "generated"; save: boolean }) =>
    post<{ seed: Seed; grammar: string; saved_to: string | null }>("/api/seeds", b),

  mutate: (b: MutationBody) => post<MutationResponse>("/api/mutations", b),
  execute: (b: MutationBody & { confirm: boolean }) => post<ExecuteResponse>("/api/sut/execute", b),

  runs: () => request<{ runs: Run[] }>("/api/runs"),
  run: (id: string) => request<{ run: Run; events_total: number; terminal: boolean }>(`/api/runs/${id}`),
  startRun: (b: RunBody) => post<{ run: Run }>("/api/runs", b),
  cancelRun: (id: string) => post<{ run: Run }>(`/api/runs/${id}/cancel`, {}),
  runLog: (id: string, offset: number) =>
    request<{ text: string; offset: number; size: number }>(`/api/runs/${id}/log?offset=${offset}`),
  runEvents: (id: string, after: number, limit = 200, steps = true) =>
    request<{ events: ProgressEvent[]; total: number; after: number }>(
      `/api/runs/${id}/events?after=${after}&limit=${limit}&steps=${steps}`),

  results: () => request<ResultsOverview>("/api/results"),
  exportResults: () =>
    post<{ exit_code: number; output: string; files: ExportFile[]; command: string }>("/api/results/export", {}),

  datasets: () => request<{ datasets: Dataset[] }>("/api/evaluation/datasets"),
  dataset: (key: string) => request<DatasetDetail>(`/api/evaluation/datasets/${encodeURIComponent(key)}`),

  crashes: () => request<{ crashes: CrashSummary[] }>("/api/crashes"),
  crash: (id: string) => request<CrashDetail>(`/api/crashes/${id}`),
  replay: (id: string) =>
    post<{ reproduced: boolean | null; exit_code: number; output: string; crash: CrashDetail }>(
      `/api/crashes/${id}/replay`, { confirm: true }),
};

export interface MutationBody {
  seed?: string | null;
  engine: "grammar" | "baseline";
  strategy?: string | null;
  rng: number;
  grammar: "fallback" | "generated";
  save_as?: string | null;
}

export interface RunBody {
  mode: Mode;
  iterations: number;
  rng: number;
  use_llm: boolean;
  llm_feedback: boolean;
  plateau_window: number;
  confirm_live: boolean;
}

export const artifactUrl = (path: string, download = false) =>
  `/api/artifacts?path=${encodeURIComponent(path)}${download ? "&download=true" : ""}`;
