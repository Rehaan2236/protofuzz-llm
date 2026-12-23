import { ChevronRight, FlaskConical, Radio, Shuffle } from "lucide-react";
import { Link } from "react-router-dom";
import type { Mode, Run } from "../api/types";
import { fmtDuration, MODE_LABEL, MODE_TONE, relTime, shortId, STATUS_TONE } from "../lib/format";
import { Badge, EmptyState } from "./ui";

export const MODE_ICON: Record<Mode, typeof Radio> = { demo: FlaskConical, protofuzz: Radio, baseline: Shuffle };

export function ModeBadge({ mode }: { mode: Mode }) {
  const Icon = MODE_ICON[mode];
  return (
    <Badge tone={MODE_TONE[mode]}>
      <Icon className="h-3 w-3" /> {MODE_LABEL[mode]}
    </Badge>
  );
}

export function RunStatus({ run }: { run: Run }) {
  const label = run.status === "running" && run.cancel_requested ? "stopping" : run.status;
  return <Badge tone={STATUS_TONE[run.status]} pulse={run.status === "running"}>{label}</Badge>;
}

export function runHeadline(run: Run): string {
  const s = run.summary;
  if (run.mode === "demo") {
    if (run.status !== "completed") return run.error ?? "—";
    return `${s.exchanges?.length ?? 0} fixture exchanges · ${s.mutation?.strategy ?? "?"}`;
  }
  if (run.status === "completed")
    return `${s.tests_executed} tests · ${s.unique_response_codes} codes · ${s.unique_states} states · ${s.hangs} hangs · ${s.crashes_candidate} crash cand.`;
  if (run.status === "running") return `running · ${run.iterations} iterations requested`;
  return run.error ?? "—";
}

export function RunTable({ runs, compact, empty }: { runs: Run[]; compact?: boolean; empty?: React.ReactNode }) {
  if (!runs.length)
    return (
      empty ?? (
        <EmptyState icon={FlaskConical} title="No runs recorded yet">
          Runs started from the Control Center are archived under <span className="mono">results/runs/</span> and appear here.
        </EmptyState>
      )
    );
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Run</th>
            <th>Mode</th>
            <th>Status</th>
            {!compact && <th>Config</th>}
            <th>Outcome</th>
            <th className="text-right">Duration</th>
            <th className="text-right">Started</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}>
              <td className="mono whitespace-nowrap text-ink-200" title={r.id}>{shortId(r.id)}</td>
              <td className="whitespace-nowrap"><ModeBadge mode={r.mode} /></td>
              <td><RunStatus run={r} /></td>
              {!compact && (
                <td className="mono whitespace-nowrap text-[12px] text-ink-300">
                  {r.mode === "demo" ? `rng=${r.rng}` : `n=${r.iterations}`}
                  {r.plateau_window ? ` w=${r.plateau_window}` : ""}
                  {r.use_llm ? " llm" : " --no-llm"}
                  {r.llm_feedback ? " +fb" : ""}
                </td>
              )}
              <td className="max-w-[360px] truncate text-[12.5px] text-ink-300" title={runHeadline(r)}>{runHeadline(r)}</td>
              <td className="mono whitespace-nowrap text-right text-ink-300">{fmtDuration(r.duration_s)}</td>
              <td className="whitespace-nowrap text-right text-[12px] text-ink-300" title={r.started_at ?? ""}>{relTime(r.started_at ?? r.created_at)}</td>
              <td className="text-right">
                <Link to={`/monitor/${r.id}`} className="inline-flex items-center text-[12px] text-cyan-300 hover:text-cyan-200" aria-label={`Open ${r.id}`}>
                  Open <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
