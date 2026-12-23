import { AlertTriangle, ArrowRight, Ban, FlaskConical, Lock, Radio, Shuffle, Square, Terminal } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError, type RunBody } from "../api/client";
import type { Mode, Run } from "../api/types";
import { ConfirmDialog, useToast } from "../components/feedback";
import { LogViewer } from "../components/LogViewer";
import { ModeBadge, RunStatus, runHeadline } from "../components/runs";
import { Badge, Code, ErrorBanner, KV, Notice, PageHeader, Panel, Toggle } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { fmtDuration, fmtTime, MODE_LABEL } from "../lib/format";
import { useAsync, useLocalState } from "../lib/hooks";

const MODES: { id: Mode; icon: typeof Radio; title: string; tag: string; tone: string; desc: string }[] = [
  { id: "demo", icon: FlaskConical, title: "Offline Demo", tag: "LOCAL FIXTURES · NO SOCKET", tone: "violet",
    desc: "Runs grammar, state machine, seed, mutation, response, progress and result on canned fixture replies. Shows the architecture end to end. It is not a server test." },
  { id: "protofuzz", icon: Radio, title: "Grammar-guided Live Fuzzing", tag: "LIVE TRAFFIC → 127.0.0.1:2121", tone: "emerald",
    desc: "PROTOFUZZ mode. Each iteration applies one grammar-aware mutation to the seed and delivers it to the real vsftpd SUT, then classifies hangs and crashes and tracks plateaus." },
  { id: "baseline", icon: Shuffle, title: "Random-Mutation Baseline", tag: "LIVE TRAFFIC → 127.0.0.1:2121", tone: "amber",
    desc: "The control. Same seed, harness and SUT, but with grammar-unaware random byte edits. Run it with the same iteration count to compare fairly." },
];

const TONES: Record<string, string> = {
  violet: "border-violet-400/50 bg-violet-400/[0.06]",
  emerald: "border-emerald-500/50 bg-emerald-500/[0.06]",
  amber: "border-amber-500/50 bg-amber-500/[0.06]",
};

const DEFAULT_LIMITS = { min_iterations: 1, max_iterations: 5000, min_plateau_window: 5, max_plateau_window: 1000 };

function commandPreview(b: RunBody): string {
  const a = ["python", "-m", "src.main"];
  if (b.mode === "demo") a.push("--demo", "--rng", String(b.rng));
  else {
    a.push(b.mode === "protofuzz" ? "--run" : "--baseline", "--iterations", String(b.iterations), "--progress-file", "results/runs/<id>/progress.jsonl");
    if (b.mode === "protofuzz") {
      a.push("--plateau-window", String(b.plateau_window));
      if (b.llm_feedback) a.push("--llm-feedback");
    }
  }
  if (!b.use_llm) a.push("--no-llm");
  return a.join(" ");
}

function RunCard({ run, onCancel }: { run: Run; onCancel: () => void }) {
  const live = run.status === "running" || run.status === "queued";
  const detail = useAsync(() => api.run(run.id), [run.id, run.status], live ? 1500 : null);
  const done = detail.data?.events_total ?? 0;
  const pct = run.iterations ? Math.min(100, (done / run.iterations) * 100) : 0;
  return (
    <Panel title={<span className="flex items-center gap-2">Current / last run <ModeBadge mode={run.mode} /></span>} icon={Terminal}
      actions={<><RunStatus run={run} />{live && run.mode !== "demo" && (
        <button className="btn-danger !py-1 text-[12px]" onClick={onCancel} disabled={run.cancel_requested}>
          <Square className="h-3 w-3" /> {run.cancel_requested ? "Stopping…" : "Stop run"}
        </button>)}</>}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_1fr]">
        <div className="space-y-4">
          <KV items={[
            ["Run ID", <span className="mono text-[12px]">{run.id}</span>],
            ["Target", run.target ? <span className="mono">{run.target}</span> : <span className="text-violet-300">none (fixtures)</span>],
            ["Started", fmtTime(run.started_at)],
            ["Finished", fmtTime(run.finished_at)],
            ["Duration", fmtDuration(run.duration_s)],
            ["Exit code", run.exit_code ?? "—"],
            ["PID", run.pid ?? "—"],
          ]} />
          {run.mode !== "demo" && (
            <div>
              <div className="mb-1 flex justify-between text-[12px] text-ink-300">
                <span>Iterations</span>
                <span className="mono">{done} / {run.iterations}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-ink-800">
                <div className={`h-full rounded-full transition-all ${run.status === "completed" ? "bg-emerald-400" : run.status === "running" ? "bg-cyan-400" : "bg-amber-400"}`} style={{ width: `${run.status === "completed" ? 100 : pct}%` }} />
              </div>
              <p className="mt-1 text-[11.5px] text-ink-400">Counted from per-test records the CLI appends to progress.jsonl.</p>
            </div>
          )}
          {run.error && <Notice tone={run.status === "failed" ? "red" : "amber"} icon={AlertTriangle} title={run.status}>{run.error}</Notice>}
          {run.status === "completed" && <Notice tone="emerald" title="Summary">{runHeadline(run)}</Notice>}
          {run.mode === "demo" && run.status === "completed" && (
            <Notice tone="violet" icon={FlaskConical} title="Fixture output">These replies came from src/harness/fixture_responder.py, not vsftpd.</Notice>
          )}
          <Link to={`/monitor/${run.id}`} className="btn-ghost w-full">Open in Execution Monitor <ArrowRight className="h-4 w-4" /></Link>
        </div>
        <LogViewer runId={run.id} live={live} height="h-72" />
      </div>
    </Panel>
  );
}

export default function Control() {
  const [params] = useSearchParams();
  const { health, config, refreshHealth } = useApp();
  const toast = useToast();
  const initial = (params.get("mode") as Mode) || "demo";
  const [mode, setMode] = useState<Mode>(MODES.some((m) => m.id === initial) ? initial : "demo");
  const [iterations, setIterations] = useLocalState("pf.iterations", 100);
  const [rng, setRng] = useLocalState("pf.rng", 0);
  const [plateau, setPlateau] = useLocalState("pf.plateau", 50);
  const [useLlm, setUseLlm] = useLocalState("pf.useLlm", false);
  const [llmFb, setLlmFb] = useLocalState("pf.llmFb", false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error>();
  const runs = useAsync(api.runs, [], 2500);

  const lim = config?.limits ?? DEFAULT_LIMITS;
  const live = mode !== "demo";
  const llmReady = !!health && health.llm.api_key_configured && health.llm.sdk_installed;
  const active = health?.active_run ?? null;
  const itersValid = Number.isInteger(iterations) && iterations >= lim.min_iterations && iterations <= lim.max_iterations;
  const plateauValid = Number.isInteger(plateau) && plateau >= lim.min_plateau_window && plateau <= lim.max_plateau_window;

  const body: RunBody = { mode, iterations, rng, use_llm: useLlm, llm_feedback: mode === "protofuzz" && llmFb, plateau_window: plateau, confirm_live: live };
  const blocker = useMemo(() => {
    if (!health) return "Waiting for API…";
    if (active) return `Run ${active.id} is still active. One experiment at a time.`;
    if (live && !health.sut.reachable) return "vsftpd is not reachable on 127.0.0.1:2121. Start it in WSL2 with `bash scripts/start_sut.sh`.";
    if (live && !itersValid) return `Iterations must be an integer between ${lim.min_iterations} and ${lim.max_iterations}.`;
    if (mode === "protofuzz" && !plateauValid) return `Plateau window must be ${lim.min_plateau_window}–${lim.max_plateau_window}.`;
    if (mode === "demo" && (!Number.isInteger(rng) || rng < 0)) return "RNG seed must be a non-negative integer.";
    return null;
  }, [health, active, live, itersValid, plateauValid, mode, rng, lim]);

  const start = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      const r = await api.startRun(body);
      toast("success", `${MODE_LABEL[mode]} started`, r.run.id);
      await Promise.all([runs.reload(), refreshHealth()]);
    } catch (e) {
      setErr(e as Error);
      toast("error", "Could not start run", (e as ApiError).message);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const cancel = async (id: string) => {
    try {
      await api.cancelRun(id);
      toast("warn", "Stop requested", "The process will be terminated. The CLI writes results only at the end, so this run will have none.");
      await runs.reload();
    } catch (e) {
      toast("error", "Stop failed", (e as Error).message);
    }
  };

  const latest = runs.data?.runs[0];
  const sel = MODES.find((m) => m.id === mode)!;

  return (
    <>
      <PageHeader kicker="Operations" title="Fuzzing Control Center"
        description="Start real backend operations. Every run invokes the existing CLI as a background process. The API allows one experiment at a time and pins the target to the local SUT." />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Execution mode">
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={mode === m.id} onClick={() => setMode(m.id)}
                className={`panel flex flex-col items-start gap-2 p-4 text-left transition-colors ${mode === m.id ? TONES[m.tone] : "hover:border-ink-500"}`}>
                <div className="flex w-full items-center justify-between">
                  <m.icon className={`h-5 w-5 ${m.tone === "violet" ? "text-violet-300" : m.tone === "emerald" ? "text-emerald-300" : "text-amber-300"}`} />
                  <span className={`h-3 w-3 rounded-full border ${mode === m.id ? "border-cyan-300 bg-cyan-400" : "border-ink-500"}`} />
                </div>
                <div className="text-[14px] font-medium text-ink-100">{m.title}</div>
                <span className={`mono text-[10.5px] tracking-wider ${m.id === "demo" ? "text-violet-300" : "text-amber-300"}`}>{m.tag}</span>
                <p className="text-[12.5px] leading-relaxed text-ink-300">{m.desc}</p>
              </button>
            ))}
          </div>

          <Panel title={`Configure: ${sel.title}`} icon={Terminal}>
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-4">
                {live ? (
                  <label className="block">
                    <span className="label">Iterations (test cases)</span>
                    <input type="number" className="input mono mt-1.5" min={lim.min_iterations} max={lim.max_iterations} value={Number.isNaN(iterations) ? "" : iterations}
                      onChange={(e) => setIterations(parseInt(e.target.value, 10))} aria-invalid={!itersValid} />
                    <span className={`mt-1 block text-[12px] ${itersValid ? "text-ink-400" : "text-red-300"}`}>
                      {lim.min_iterations}–{lim.max_iterations}, validated by the API. Each test opens one FTP session (5 s socket timeout).
                    </span>
                    <div className="mt-2 flex gap-1.5">
                      {[25, 100, 500, 1000].map((n) => (
                        <button key={n} className={`chip ${iterations === n ? "border-cyan-500/50 text-cyan-200" : "border-ink-600 text-ink-300 hover:text-ink-100"}`} onClick={() => setIterations(n)}>{n}</button>
                      ))}
                    </div>
                  </label>
                ) : (
                  <label className="block">
                    <span className="label">Mutation RNG seed</span>
                    <input type="number" min={0} className="input mono mt-1.5" value={Number.isNaN(rng) ? "" : rng} onChange={(e) => setRng(parseInt(e.target.value, 10))} />
                    <span className="mt-1 block text-[12px] text-ink-400">Passed as --rng. The same seed reproduces the same demo mutation.</span>
                  </label>
                )}
                {mode === "protofuzz" && (
                  <label className="block">
                    <span className="label">Plateau window</span>
                    <input type="number" className="input mono mt-1.5" value={Number.isNaN(plateau) ? "" : plateau} min={lim.min_plateau_window} max={lim.max_plateau_window}
                      onChange={(e) => setPlateau(parseInt(e.target.value, 10))} aria-invalid={!plateauValid} />
                    <span className="mt-1 block text-[12px] text-ink-400">Consecutive tests with no new code/state before a plateau is declared.</span>
                  </label>
                )}
              </div>
              <div className="space-y-4">
                <div>
                  <span className="label">Target</span>
                  <div className="mt-1.5 flex items-center gap-2 rounded-md border border-ink-700 bg-ink-850 px-3 py-1.5">
                    <Lock className="h-3.5 w-3.5 text-ink-400" />
                    <span className="mono text-[13px] text-ink-200">{live ? "127.0.0.1:2121 (vsftpd)" : "none: no socket is opened"}</span>
                  </div>
                  <span className="mt-1 block text-[12px] text-ink-400">Fixed server-side. The API rejects host/port fields and forces PROTOFUZZ_HOST in the child process.</span>
                </div>
                <Toggle checked={useLlm} onChange={setUseLlm} label="Use Claude grammar extraction"
                  hint={<>Off passes <span className="mono">--no-llm</span> (committed fallback grammar). On runs extract_grammar(): cache → Claude → fallback.{!llmReady && health && " Claude is unavailable here, so it would fall back."}</>} />
                {mode === "protofuzz" && (
                  <Toggle checked={llmFb} onChange={setLlmFb} disabled={!llmReady} label="Claude feedback on plateau (--llm-feedback)"
                    hint={llmReady ? "Each plateau makes one billed Claude call (counted as api_calls)." : "Requires the anthropic SDK and ANTHROPIC_API_KEY."} />
                )}
              </div>
            </div>
            <div className="mt-5">
              <span className="label">Command the API will execute (argument array, no shell)</span>
              <Code className="mt-1.5" maxH="max-h-24">{commandPreview(body)}</Code>
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t border-ink-800 pt-4 sm:flex-row sm:items-center">
              {blocker ? (
                <div className="flex flex-1 items-center gap-2 text-[12.5px] text-amber-300"><Ban className="h-4 w-4" /> {blocker}</div>
              ) : (
                <div className="flex-1 text-[12.5px] text-ink-300">{live ? "A confirmation dialog appears before any traffic is sent." : "Safe to run anywhere. No network access."}</div>
              )}
              <button className={live ? "btn-amber" : "btn-primary"} disabled={!!blocker || busy} onClick={() => (live ? setConfirm(true) : void start())}>
                <sel.icon className="h-4 w-4" /> {busy ? "Starting…" : `Start ${sel.title}`}
              </button>
            </div>
            {err && <div className="mt-3"><ErrorBanner error={err} /></div>}
          </Panel>

          {latest ? <RunCard key={latest.id} run={latest} onCancel={() => cancel(latest.id)} /> : runs.error ? <ErrorBanner error={runs.error} onRetry={runs.reload} /> : null}
        </div>

        <div className="space-y-5">
          <Panel title="Pre-flight" icon={AlertTriangle}>
            <ul className="space-y-2.5 text-[12.5px]">
              {[
                ["API adapter", !!health, health ? "online" : "offline"],
                ["vsftpd SUT 127.0.0.1:2121", !!health?.sut.reachable, health?.sut.reachable ? "reachable" : "not reachable (needed for live modes only)"],
                ["Concurrent runs", !active, active ? `busy: ${active.id}` : "none active"],
                ["anthropic SDK", !!health?.llm.sdk_installed, health?.llm.sdk_installed ? "installed" : "missing (fallback grammar)"],
                ["ANTHROPIC_API_KEY", !!health?.llm.api_key_configured, health?.llm.api_key_configured ? "configured (value hidden)" : "not set"],
              ].map(([k, ok, v]) => (
                <li key={k as string} className="flex items-start justify-between gap-3">
                  <span className="text-ink-200">{k}</span>
                  <Badge tone={ok ? "emerald" : "amber"} pulse={false}>{v as string}</Badge>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Mode semantics" icon={FlaskConical}>
            <div className="space-y-3 text-[12.5px] leading-relaxed text-ink-300">
              <p><span className="text-violet-300">Offline demo</span> results are fixture replies (<span className="mono">[FIXTURE]</span> banner). They never count toward experiment metrics.</p>
              <p><span className="text-emerald-300">Live</span> and <span className="text-amber-300">baseline</span> runs refuse to start when the SUT is down. A failed live run is recorded as failed and fixture data is never substituted.</p>
              <p>Stopping a live run terminates the process. The CLI writes <span className="mono">results_&lt;mode&gt;.json</span> only at the end, so a stopped run has no results file.</p>
              <p>The CLI overwrites <span className="mono">results/results_&lt;mode&gt;.json</span> on each run, so the API keeps a copy per run in <span className="mono">results/runs/&lt;id&gt;/</span>.</p>
            </div>
          </Panel>
          <Panel title="Start the SUT (WSL2)" icon={Terminal}>
            <Code maxH="max-h-40">{`bash scripts/start_sut.sh\npython scripts/connectivity_test.py`}</Code>
            <p className="mt-2 text-[12px] text-ink-400">The dashboard does not start or stop vsftpd because that needs sudo.</p>
          </Panel>
        </div>
      </div>

      <ConfirmDialog open={confirm} title={`Send live test traffic? (${sel.title})`} confirmLabel={busy ? "Starting…" : "Start live run"} tone="amber" busy={busy}
        onConfirm={() => void start()} onCancel={() => setConfirm(false)}>
        <p>This will open <b>{iterations}</b> FTP session{iterations === 1 ? "" : "s"} to the isolated vsftpd SUT at <span className="mono">127.0.0.1:2121</span>, sending {mode === "protofuzz" ? "grammar-aware" : "random-byte"} mutated commands designed to provoke abnormal behaviour.</p>
        <ul className="list-disc space-y-1 pl-5 text-ink-300">
          <li>Only the local loopback SUT is targeted. No other host can be selected.</li>
          <li>vsftpd may hang or crash. Crash candidates are written to <span className="mono">crashes/</span>.</li>
          {useLlm && <li>Grammar extraction may call the Claude API (billed) unless a cached grammar exists.</li>}
          {mode === "protofuzz" && llmFb && <li>Each plateau triggers a billed Claude feedback call.</li>}
        </ul>
        <div className="mono rounded border border-ink-700 bg-ink-950 p-2 text-[11.5px] text-ink-300">{commandPreview(body)}</div>
      </ConfirmDialog>
    </>
  );
}
