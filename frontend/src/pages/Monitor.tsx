import { Activity, AlertTriangle, ArrowRightLeft, Clock, FlaskConical, ListTree, Radio, Square, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import type { ProgressEvent, Run } from "../api/types";
import { useToast } from "../components/feedback";
import { LogViewer } from "../components/LogViewer";
import { ModeBadge, RunStatus } from "../components/runs";
import { Badge, EmptyState, ErrorBanner, KV, Loading, Notice, PageHeader, Panel, Stat } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { CHART, TooltipBox } from "../lib/chart";
import { codeTone, fmtDuration, fmtTime, outcomeTone, shortId, visible } from "../lib/format";
import { useAsync } from "../lib/hooks";

function useElapsed(run: Run | undefined, clockSkew: number) {
  const [now, setNow] = useState(Date.now());
  const running = run?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  if (!run) return null;
  // started_ts is the server's clock (e.g. WSL2); shift the browser clock onto it.
  if (running && run.started_ts) return Math.max(0, now / 1000 + clockSkew - run.started_ts);
  return run.duration_s;
}

/** Incrementally accumulates progress.jsonl records (without per-step payloads). */
function useEvents(runId: string | undefined, live: boolean) {
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const [err, setErr] = useState<Error>();
  const count = useRef(0);
  useEffect(() => {
    setEvents([]);
    count.current = 0;
    if (!runId) return;
    let stop = false;
    let timer: number | undefined;
    const tick = async () => {
      try {
        for (let i = 0; i < 50; i++) {
          const r = await api.runEvents(runId, count.current, 1000, false);
          if (stop) return;
          if (r.events.length) {
            count.current += r.events.length;
            setEvents((e) => [...e, ...r.events]);
          }
          if (count.current >= r.total || !r.events.length) break;
        }
        setErr(undefined);
      } catch (e) {
        setErr(e as Error);
      }
      if (!stop && live) timer = window.setTimeout(tick, 1500);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [runId, live]);
  return { events, err };
}

function Exchanges({ runId, total, live }: { runId: string; total: number; live: boolean }) {
  const n = 12;
  const recent = useAsync(() => api.runEvents(runId, Math.max(0, total - n), n, true), [runId, Math.floor(total / 3)], live ? 2500 : null);
  const [open, setOpen] = useState<number | null>(null);
  const evs = [...(recent.data?.events ?? [])].reverse();
  if (!evs.length) return <EmptyState icon={ArrowRightLeft} title="No exchanges recorded yet">Request/response pairs appear as the CLI appends per-test records.</EmptyState>;
  return (
    <div className="space-y-1.5">
      {evs.map((e) => (
        <div key={e.test} className="rounded-md border border-ink-700 bg-ink-850/60">
          <button className="flex w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setOpen(open === e.test ? null : e.test)} aria-expanded={open === e.test}>
            <span className="mono w-12 text-[12px] text-ink-400">#{e.test}</span>
            <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
            <span className="mono truncate text-[12px] text-ink-200">{e.strategy}</span>
            {e.kind && <Badge tone={e.kind === "crash" ? "red" : "amber"}>{e.kind} candidate</Badge>}
            {e.plateau && <Badge tone="cyan">plateau</Badge>}
            <span className="ml-auto flex flex-wrap justify-end gap-1">
              {e.response_codes.slice(0, 10).map((c, i) => <Badge key={i} tone={codeTone(c)} mono>{c}</Badge>)}
            </span>
          </button>
          {open === e.test && (
            <div className="border-t border-ink-700 px-3 py-2">
              {e.original !== undefined && e.mutated !== undefined && (
                <div className="mono mb-2 space-y-0.5 text-[12px]">
                  <div><span className="text-ink-400">orig </span><span className="text-ink-200">{visible(String(e.original))}</span></div>
                  <div><span className="text-ink-400">mut  </span><span className="text-amber-200">{visible(String(e.mutated))}</span></div>
                </div>
              )}
              <table className="table">
                <thead><tr><th>#</th><th>Sent</th><th>Reply</th><th>State</th></tr></thead>
                <tbody>
                  {(e.steps ?? []).map((s) => (
                    <tr key={s.index}>
                      <td className="mono text-ink-400">{s.index}</td>
                      <td className="mono max-w-[340px] break-all text-[12px] text-cyan-200">{visible(s.raw_sent, 90)}</td>
                      <td className="mono max-w-[340px] break-all text-[12px]"><Badge tone={codeTone(s.response_code)} mono>{s.response_code || "—"}</Badge> <span className="text-ink-300">{visible(s.response_raw, 80)}</span></td>
                      <td className="mono whitespace-nowrap text-[11.5px] text-ink-300">{s.state_before} → {s.state_after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {e.error && <div className="mono mt-2 text-[12px] text-amber-300">error: {e.error}</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function DemoView({ run }: { run: Run }) {
  const s = run.summary;
  if (run.status !== "completed") return null;
  return (
    <Panel title="Demo pipeline output" icon={FlaskConical} actions={<Badge tone="violet">LOCAL FIXTURES · NOT LIVE VSFTPD</Badge>}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="label mb-2">Seed (state machine walk)</div>
          <table className="table">
            <tbody>
              {(s.seed ?? []).map((c, i) => (
                <tr key={i}><td className="mono text-[11.5px] text-ink-400">{c.state}</td><td className="mono text-[12px] text-ink-100">{c.raw}</td></tr>
              ))}
            </tbody>
          </table>
          {s.mutation && (
            <div className="mt-3 text-[12.5px] text-ink-300">
              Mutation <span className="mono text-amber-200">{s.mutation.strategy}</span>
              {s.mutation.target_index >= 0 ? <> at index <span className="mono">{s.mutation.target_index}</span> in state <span className="mono">{s.mutation.state}</span></> : " (sequence-level)"}
            </div>
          )}
          {s.progress && (
            <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
              {Object.entries(s.progress).map(([k, v]) => <Badge key={k} tone="slate" mono>{k}={v}</Badge>)}
            </div>
          )}
        </div>
        <div>
          <div className="label mb-2">Fixture exchanges</div>
          {s.banner && <div className="mono mb-1 text-[12px] text-ink-300">&lt;&lt;&lt; {s.banner}</div>}
          <table className="table">
            <thead><tr><th>Sent</th><th>Fixture reply</th><th>State</th></tr></thead>
            <tbody>
              {(s.exchanges ?? []).map((x, i) => (
                <tr key={i}>
                  <td className="mono max-w-[200px] break-all text-[12px] text-cyan-200">{visible(x.sent, 60)}</td>
                  <td className="text-[12px]"><Badge tone={codeTone(x.code)} mono>{x.code}</Badge> <span className="text-ink-300">{x.response.slice(4)}</span></td>
                  <td className="mono text-[11.5px] text-ink-300">{x.state_after}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.classification && <p className="mt-2 text-[12px] text-ink-300">Classification: {s.classification}</p>}
        </div>
      </div>
    </Panel>
  );
}

export default function Monitor() {
  const { runId } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { health, clockSkew } = useApp();
  const list = useAsync(api.runs, [], 3000);
  const runs = list.data?.runs ?? [];
  const selectedId = runId ?? health?.active_run?.id ?? runs[0]?.id;
  const run = runs.find((r) => r.id === selectedId);
  const isLive = run?.status === "running" || run?.status === "queued";
  const { events, err } = useEvents(run && run.mode !== "demo" ? run.id : undefined, !!isLive);
  const elapsed = useElapsed(run, clockSkew);

  const agg = useMemo(() => {
    const outcomes: Record<string, number> = {};
    let crash = 0, hang = 0, plateaus = 0, errors = 0;
    for (const e of events) {
      outcomes[e.outcome] = (outcomes[e.outcome] ?? 0) + 1;
      if (e.kind === "crash") crash++;
      if (e.kind === "hang") hang++;
      if (e.plateau) plateaus++;
      if (e.error) errors++;
    }
    const last = events[events.length - 1];
    const step = Math.max(1, Math.floor(events.length / 400));
    const series = events.filter((_, i) => i % step === 0 || i === events.length - 1).map((e) => ({ test: e.test, codes: e.total_codes, states: e.total_states }));
    return { outcomes, crash, hang, plateaus, errors, last, series };
  }, [events]);

  const failures = events.filter((e) => e.error).slice(-15).reverse();

  if (list.error && !list.data) return <><PageHeader title="Execution Monitor" /><ErrorBanner error={list.error} onRetry={list.reload} /></>;
  if (!list.data) return <><PageHeader title="Execution Monitor" /><Loading /></>;
  if (!run)
    return (
      <>
        <PageHeader kicker="Operations" title="Execution Monitor" />
        <EmptyState icon={Activity} title={runId ? `Run ${runId} not found` : "Nothing to monitor yet"} action={<Link to="/control" className="btn-primary">Open Control Center</Link>}>
          Start a demo, live fuzzing or baseline run. Its process output, per-test records and FTP exchanges stream here.
        </EmptyState>
      </>
    );

  const rate = events.length && elapsed ? events.length / elapsed : null;

  return (
    <>
      <PageHeader kicker="Operations" title="Execution Monitor"
        description={isLive ? "Live view. Data comes from the CLI's per-test progress file and process output, polled every 1–2 s." : "Historical view of a finished run, read from its archived log and progress file."}
        actions={
          <select className="input mono !w-auto max-w-[320px] text-[12px]" value={run.id} onChange={(e) => nav(`/monitor/${e.target.value}`)} aria-label="Select run">
            {runs.map((r) => <option key={r.id} value={r.id}>{shortId(r.id)} · {r.mode} · {r.status}</option>)}
          </select>
        } />

      <div className="space-y-5">
        <div className="panel flex flex-col gap-4 p-4 md:flex-row md:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <ModeBadge mode={run.mode} />
            <RunStatus run={run} />
            {isLive ? <Badge tone="cyan" pulse>LIVE UPDATES</Badge> : <Badge tone="slate">HISTORICAL</Badge>}
            {run.mode === "demo" && <Badge tone="violet">fixtures, no socket</Badge>}
          </div>
          <div className="mono truncate text-[12px] text-ink-300 md:flex-1">{run.id}</div>
          <div className="flex items-center gap-4 text-[12.5px] text-ink-300">
            <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> {fmtDuration(elapsed)}</span>
            <span>started {fmtTime(run.started_at)}</span>
            {isLive && run.mode !== "demo" && (
              <button className="btn-danger !py-1 text-[12px]" disabled={run.cancel_requested}
                onClick={async () => { try { await api.cancelRun(run.id); toast("warn", "Stop requested"); void list.reload(); } catch (e) { toast("error", "Stop failed", (e as Error).message); } }}>
                <Square className="h-3 w-3" /> Stop
              </button>
            )}
          </div>
        </div>

        {run.error && <Notice tone={run.status === "failed" ? "red" : "amber"} icon={AlertTriangle} title={`Run ${run.status}`}>{run.error}</Notice>}

        {run.mode === "demo" ? (
          <DemoView run={run} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Progress" icon={Radio} tone="cyan" value={`${events.length}/${run.iterations}`} sub={run.iterations ? `${((events.length / run.iterations) * 100).toFixed(0)}%` : ""} />
              <Stat label="Rate" icon={TrendingUp} value={rate ? rate.toFixed(2) : "—"} sub="test cases / s" hint="Per-test records ÷ elapsed wall-clock (includes liveness probes)" />
              <Stat label="Reply codes" value={agg.last?.total_codes ?? 0} sub="distinct, cumulative" />
              <Stat label="States" value={agg.last?.total_states ?? 0} sub="distinct, cumulative" />
              <Stat label="Hang cand." tone={agg.hang ? "amber" : undefined} value={agg.hang} sub="timeouts, server alive" />
              <Stat label="Crash cand." tone={agg.crash ? "red" : undefined} value={agg.crash} sub="server unreachable after" />
            </div>
            <ErrorBanner error={err} />

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
              <Panel title="Progress signal" icon={TrendingUp} subtitle="Cumulative distinct reply codes and protocol states per test case">
                {agg.series.length ? (
                  <div className="h-64">
                    <ResponsiveContainer>
                      <LineChart data={agg.series} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                        <CartesianGrid {...CHART.grid} />
                        <XAxis dataKey="test" {...CHART.axis} />
                        <YAxis allowDecimals={false} {...CHART.axis} />
                        <Tooltip content={<TooltipBox labelPrefix="test #" />} />
                        <Legend {...CHART.legend} />
                        <Line type="stepAfter" dataKey="codes" name="reply codes" stroke={CHART.c.cyan} dot={false} strokeWidth={2} isAnimationActive={false} />
                        <Line type="stepAfter" dataKey="states" name="states" stroke={CHART.c.emerald} dot={false} strokeWidth={2} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState icon={TrendingUp} title={isLive ? "Waiting for the first test case…" : "No per-test records"}>
                    {isLive ? "The first record appears once the first FTP session completes." : "This run produced no progress.jsonl, either because it failed before the first test or it ran outside the dashboard."}
                  </EmptyState>
                )}
              </Panel>
              <Panel title="Outcomes" icon={ListTree}>
                {Object.keys(agg.outcomes).length ? (
                  <ul className="space-y-2">
                    {Object.entries(agg.outcomes).sort((a, b) => b[1] - a[1]).map(([o, n]) => (
                      <li key={o}>
                        <div className="flex justify-between text-[12.5px]"><Badge tone={outcomeTone(o)}>{o}</Badge><span className="mono text-ink-200">{n}</span></div>
                        <div className="mt-1 h-1 rounded bg-ink-800"><div className="h-1 rounded bg-ink-400" style={{ width: `${(n / events.length) * 100}%` }} /></div>
                      </li>
                    ))}
                    <li className="pt-2 text-[12px] text-ink-300">Plateaus detected: <span className="mono text-ink-100">{agg.plateaus}</span> · API calls: <span className="mono text-ink-100">{agg.last?.api_calls ?? 0}</span></li>
                  </ul>
                ) : <p className="text-[12.5px] text-ink-300">No outcomes yet.</p>}
              </Panel>
            </div>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
              <Panel title="Recent FTP exchanges" icon={ArrowRightLeft} subtitle="Last 12 test cases · click to expand request/response steps">
                <Exchanges runId={run.id} total={events.length} live={!!isLive} />
              </Panel>
              <Panel title="Connection failures & timeouts" icon={AlertTriangle} subtitle={`${agg.errors} test case(s) with a harness error`}>
                {failures.length ? (
                  <ul className="space-y-2">
                    {failures.map((e) => (
                      <li key={e.test} className="rounded border border-ink-700 bg-ink-850/60 p-2">
                        <div className="flex items-center justify-between"><span className="mono text-[12px] text-ink-400">#{e.test} · {e.strategy}</span><Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge></div>
                        <div className="mono mt-1 break-all text-[11.5px] text-amber-200">{e.error}</div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[12.5px] text-ink-300">No connection errors or timeouts recorded.</p>}
              </Panel>
            </div>
          </>
        )}

        <Panel title="Process output" icon={Activity} subtitle={<span className="mono">{run.command.join(" ")}</span>}>
          <LogViewer runId={run.id} live={!!isLive} />
          <div className="mt-3">
            <KV items={[["Exit code", run.exit_code ?? "—"], ["Finished", fmtTime(run.finished_at)], ["Crash dirs created", run.crash_dirs.length ? run.crash_dirs.map((c) => <Link key={c} className="mono mr-2 text-cyan-300" to={`/triage/${c}`}>{c}</Link>) : "none"]]} />
          </div>
        </Panel>
      </div>
    </>
  );
}
