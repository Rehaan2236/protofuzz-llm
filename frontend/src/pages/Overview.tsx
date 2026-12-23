import {
  Activity, AlertOctagon, ArrowRight, BarChart3, Bug, FileText, FlaskConical, Hourglass, Layers, Radio, ScrollText, Server, Shuffle, Timer,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { RunStatus, RunTable } from "../components/runs";
import { Badge, ErrorBanner, Notice, PageHeader, Panel, Skeleton, Stat } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { fmtDuration, MODE_LABEL } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { STAGES } from "../lib/pipeline";

function ActiveRun() {
  const { health } = useApp();
  const run = health?.active_run;
  const detail = useAsync(() => (run ? api.run(run.id) : Promise.resolve(null)), [run?.id], run ? 2000 : null);
  if (!run) return null;
  const done = detail.data?.events_total ?? 0;
  const pct = run.iterations ? Math.min(100, (done / run.iterations) * 100) : null;
  return (
    <Panel title="Active experiment" icon={Activity} actions={<RunStatus run={run} />}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[13px]">
            <span className="font-medium text-ink-100">{MODE_LABEL[run.mode]}</span>
            <span className="mono text-ink-400">{run.id}</span>
          </div>
          {run.mode === "demo" ? (
            <p className="mt-1 text-[12.5px] text-ink-300">Offline demo on local fixtures. Usually finishes in under two seconds.</p>
          ) : (
            <>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800">
                <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${pct ?? 0}%` }} />
              </div>
              <div className="mono mt-1.5 text-[12px] text-ink-300">{done} / {run.iterations} test cases, from the per-test progress file</div>
            </>
          )}
        </div>
        <Link to={`/monitor/${run.id}`} className="btn-cyan">Open monitor <ArrowRight className="h-4 w-4" /></Link>
      </div>
    </Panel>
  );
}

export default function Overview() {
  const { health, healthError } = useApp();
  const runs = useAsync(api.runs, [], 4000);
  const crashes = useAsync(api.crashes, [], 8000);

  const all = runs.data?.runs ?? [];
  const live = all.filter((r) => r.mode !== "demo" && r.status === "completed");
  const iterations = live.reduce((a, r) => a + (r.summary.tests_executed ?? 0), 0);
  const hangs = live.reduce((a, r) => a + (r.summary.hangs ?? 0), 0);
  const crashList = crashes.data?.crashes ?? [];
  const reproduced = crashList.filter((c) => c.metadata.reproduced === true).length;
  const demos = all.filter((r) => r.mode === "demo" && r.status === "completed").length;
  const loaded = !!runs.data;
  const pending = runs.error || crashes.error ? "—" : "…";

  const active = health?.active_run;
  const execMode = active ? (active.mode === "demo" ? "Offline Demo" : active.mode === "protofuzz" ? "Live Fuzzing" : "Random Baseline") : "Idle";

  return (
    <>
      <PageHeader
        kicker="Computer Networks · Protocol fuzzing"
        title="Mission overview"
        description="An LLM-guided, grammar-based fuzzer for FTP. Claude extracts an RFC 959 grammar, a state machine keeps generated sessions legal, grammar-aware mutations probe the isolated vsftpd server, and findings are replayed and compared against a random-mutation baseline."
        actions={<Link to="/control" className="btn-primary"><Radio className="h-4 w-4" /> New experiment</Link>}
      />

      <div className="space-y-5">
        <ErrorBanner error={healthError} onRetry={() => location.reload()} />

        <div className="panel grid-bg overflow-hidden">
          <div className="grid gap-px bg-ink-800 md:grid-cols-4">
            {[
              { k: "Backend connectivity", v: healthError ? <Badge tone="red" pulse={false}>API unreachable</Badge> : health ? <Badge tone="emerald" pulse={false}>FastAPI adapter online</Badge> : <Skeleton className="h-5 w-32" />, s: health ? `Python ${health.python} · ${health.platform}` : "Polling /api/health" },
              { k: "Execution mode", v: <Badge tone={active ? "cyan" : "slate"} pulse={!!active}>{execMode}</Badge>, s: active ? active.id : "No experiment running" },
              { k: "System under test", v: <span className="mono text-[13px] text-ink-100">vsftpd @ 127.0.0.1:2121</span>, s: health ? (health.sut.reachable ? "TCP probe: accepting connections" : "TCP probe: not reachable, live modes disabled") : "…" },
              { k: "Claude integration", v: health ? <Badge tone={health.llm.api_key_configured && health.llm.sdk_installed ? "emerald" : "amber"} pulse={false}>{health.llm.api_key_configured && health.llm.sdk_installed ? "Available" : "Fallback grammar only"}</Badge> : <Skeleton className="h-5 w-24" />, s: health ? `SDK ${health.llm.sdk_installed ? "installed" : "missing"} · key ${health.llm.api_key_configured ? "set" : "not set"}` : "…" },
            ].map((c) => (
              <div key={c.k} className="bg-ink-900/95 p-4">
                <div className="label">{c.k}</div>
                <div className="mt-2">{c.v}</div>
                <div className="mt-1.5 truncate text-[12px] text-ink-300">{c.s}</div>
              </div>
            ))}
          </div>
        </div>

        <ActiveRun />

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Stat label="Live test cases" icon={Layers} value={loaded ? iterations.toLocaleString() : pending} sub={loaded ? `${live.length} completed live run${live.length === 1 ? "" : "s"}` : " "} hint="Sum of tests_executed across completed live and baseline runs started from this dashboard" />
          <Stat label="Crash candidates" icon={AlertOctagon} tone={crashList.length ? "red" : undefined} value={crashes.data ? crashList.length : pending} sub="crashes/crash_* directories" hint="Abnormal outcome and server unreachable afterwards. Not confirmed until replayed." />
          <Stat label="Reproduced" icon={Bug} tone={reproduced ? "red" : undefined} value={crashes.data ? reproduced : pending} sub="confirmed by replay.py" />
          <Stat label="Hang candidates" icon={Hourglass} tone={hangs ? "amber" : undefined} value={loaded ? hangs : pending} sub="counted, not captured" hint="The backend counts hangs in RunStats but does not write artifacts for them" />
          <Stat label="Offline demos" icon={FlaskConical} value={loaded ? demos : pending} sub="local fixtures only" />
        </div>

        {loaded && live.length === 0 && (
          <Notice title="No live experiments yet" icon={Server}>
            Counters stay at zero until a live run completes against vsftpd. The offline demo exercises the pipeline on fixtures and never contributes to these numbers.
          </Notice>
        )}

        <div className="grid gap-5 xl:grid-cols-3">
          <Panel title="Quick actions" icon={Timer} className="xl:col-span-1" bodyClass="p-2">
            {[
              { to: "/control?mode=demo", icon: FlaskConical, t: "Run offline demo", d: "Full pipeline on fixtures, no server needed", tone: "text-violet-300" },
              { to: "/control?mode=protofuzz", icon: Radio, t: "Start live fuzzing", d: "Grammar-aware mutations → local vsftpd", tone: "text-emerald-300" },
              { to: "/control?mode=baseline", icon: Shuffle, t: "Run random baseline", d: "Same harness, grammar-unaware mutations", tone: "text-amber-300" },
              { to: "/grammar", icon: ScrollText, t: "Inspect grammar", d: "Rules, validation, provenance", tone: "text-cyan-300" },
              { to: "/evaluation", icon: BarChart3, t: "Compare results", d: "Grammar-guided vs baseline", tone: "text-cyan-300" },
              { to: "/reports", icon: FileText, t: "Results & reports", d: "JSON, CSV, graphs, crash reports", tone: "text-ink-200" },
            ].map((a) => (
              <Link key={a.t} to={a.to} className="group flex items-center gap-3 rounded-md px-3 py-2.5 hover:bg-ink-850">
                <a.icon className={`h-4 w-4 ${a.tone}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-ink-100">{a.t}</div>
                  <div className="truncate text-[12px] text-ink-300">{a.d}</div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 text-ink-500 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-200" />
              </Link>
            ))}
          </Panel>

          <Panel title="Recent runs" icon={Activity} className="xl:col-span-2" bodyClass="p-0"
            actions={<Link to="/reports" className="text-[12px] text-cyan-300 hover:text-cyan-200">All runs →</Link>}>
            <div className="p-3">
              <ErrorBanner error={runs.error} onRetry={runs.reload} />
              {!runs.data && !runs.error ? (
                <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-7" />)}</div>
              ) : runs.data ? (
                <RunTable runs={all.slice(0, 6)} compact />
              ) : null}
            </div>
          </Panel>
        </div>

        <Panel title="Pipeline at a glance" icon={Layers} actions={<Link to="/pipeline" className="text-[12px] text-cyan-300 hover:text-cyan-200">Interactive diagram →</Link>}>
          <ol className="flex flex-wrap items-center gap-y-2 text-[12px]">
            {STAGES.map((s, i) => (
              <li key={s.id} className="flex items-center">
                <span className={`rounded border px-2 py-1 ${s.id === "llm" || s.id === "plateau" ? "border-cyan-500/30 bg-cyan-500/5 text-cyan-200" : s.id === "sut" ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-200" : "border-ink-600 bg-ink-850 text-ink-200"}`}>
                  <span className="mono mr-1.5 text-ink-400">{String(s.n).padStart(2, "0")}</span>{s.title}
                </span>
                {i < STAGES.length - 1 && <ArrowRight className="mx-1 h-3 w-3 text-ink-500" />}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[12px] text-ink-300">
            Cyan stages call Claude. On a plateau, stage 10 loops back to stage 2. Mean live duration so far: {live.length ? fmtDuration(live.reduce((a, r) => a + (r.duration_s ?? 0), 0) / live.length) : "no live runs"}.
          </p>
        </Panel>
      </div>
    </>
  );
}
