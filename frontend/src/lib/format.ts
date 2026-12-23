import type { Mode, RunStatus } from "../api/types";

export const MODE_LABEL: Record<Mode, string> = {
  demo: "Offline Demo",
  protofuzz: "Grammar-guided Live",
  baseline: "Random Baseline",
};

export type Tone = "emerald" | "amber" | "red" | "cyan" | "slate" | "violet";

export const STATUS_TONE: Record<RunStatus, Tone> = {
  queued: "slate",
  running: "cyan",
  completed: "emerald",
  failed: "red",
  cancelled: "amber",
  timeout: "amber",
  interrupted: "amber",
};

export const MODE_TONE: Record<Mode, Tone> = { demo: "violet", protofuzz: "emerald", baseline: "amber" };

export function fmtDuration(s: number | null | undefined): string {
  if (s == null || Number.isNaN(s)) return "—";
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  if (m < 60) return `${m}m ${r}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 45) return "just now";
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  return `${Math.round(diff / 86400)} d ago`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function shortId(id: string): string {
  // run_20261014_101500_protofuzz_ab12 -> 1014·1015·ab12
  const m = id.match(/^run_\d{4}(\d{4})_(\d{4})\d{2}_\w+_([0-9a-f]{4})$/);
  return m ? `${m[1]}·${m[2]}·${m[3]}` : id;
}

/** FTP reply-code class tone: 1xx/2xx/3xx positive, 4xx transient, 5xx permanent. */
export function codeTone(code: string | null | undefined): Tone {
  if (!code) return "slate";
  if (code[0] === "5") return "red";
  if (code[0] === "4") return "amber";
  if (code[0] === "1" || code[0] === "3") return "cyan";
  return "emerald";
}

export function outcomeTone(o: string | null | undefined): Tone {
  if (!o || o === "NORMAL") return "emerald";
  if (o === "TIMEOUT") return "amber";
  if (o === "SERVER_UNAVAILABLE" || o === "ABNORMAL_TERMINATION") return "red";
  return "amber";
}

export function visible(s: string, max = 120): string {
  const shown = s.replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return shown.length > max ? `${shown.slice(0, max)}… (+${shown.length - max})` : shown;
}
