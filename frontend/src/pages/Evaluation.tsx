import { AlertTriangle, BarChart3, Bug, Gauge, GitCompare, Info, Layers, ScrollText, Scale, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import type { CrashSummary, Dataset, DatasetDetail, GrammarEntry } from "../api/types";
import { Badge, EmptyState, ErrorBanner, Loading, Notice, PageHeader, Panel, Unavailable } from "../components/ui";
import { CHART, TooltipBox } from "../lib/chart";
import { fmtDuration, fmtTime, shortId } from "../lib/format";
import { useAsync } from "../lib/hooks";

const STATE_ORDER = ["CONNECTED", "USER_SENT", "AUTHENTICATED", "TRANSFER_READY", "TRANSFER", "CLOSED"];
const STATE_SHORT: Record<string, string> = { CONNECTED: "CONN", USER_SENT: "USER", AUTHENTICATED: "AUTH", TRANSFER_READY: "XFER_RDY", TRANSFER: "XFER", CLOSED: "CLOSED" };

interface Metrics {
  label: string;
  tests: number;
  codes: string[];
  states: string[];
  hangs: number;
  crashCand: number;
  duration: number;
  ips: number | null;
  apiCalls: number;
  ttfc: number | null | undefined;     // undefined = not measurable for this dataset
  stateReach: Record<string, number> | null; // fraction of sequences reaching each state
  outcomes: Record<string, number>;
  byState: { state: string; tests: number; rej5xx: number; abnormal: number }[];
  byStrategy: { strategy: string; tests: number; newCodes: number; abnormal: number; rej5xx: number }[];
  codeFreq: Record<string, number>;
  replayed: number;
  reproduced: number;
  signatures: number;
  crashDirs: number;
  seriesByTest: { test: number; codes: number; states: number }[];
  seriesByTime: { t: number; codes: number }[];
  usesLlm: boolean | null;
}

function compute(d: DatasetDetail, crashes: CrashSummary[]): Metrics {
  const r = d.results;
  const pt = r.per_test ?? [];
  const outcomes: Record<string, number> = {};
  const codeFreq: Record<string, number> = {};
  const st = new Map<string, { tests: number; rej5xx: number; abnormal: number }>();
  const sg = new Map<string, { tests: number; newCodes: number; abnormal: number; rej5xx: number }>();
  let cum = 0;
  const seriesByTime: { t: number; codes: number }[] = [];
  for (const t of pt) {
    outcomes[t.outcome] = (outcomes[t.outcome] ?? 0) + 1;
    const has5 = t.response_codes.some((c) => c.startsWith("5"));
    const ab = t.outcome !== "NORMAL";
    for (const c of t.response_codes) codeFreq[c] = (codeFreq[c] ?? 0) + 1;
    const s = st.get(t.state ?? "N/A") ?? { tests: 0, rej5xx: 0, abnormal: 0 };
    s.tests++; if (has5) s.rej5xx++; if (ab) s.abnormal++;
    st.set(t.state ?? "N/A", s);
    const g = sg.get(t.strategy ?? "?") ?? { tests: 0, newCodes: 0, abnormal: 0, rej5xx: 0 };
    g.tests++; g.newCodes += t.new_codes; if (ab) g.abnormal++; if (has5) g.rej5xx++;
    sg.set(t.strategy ?? "?", g);
    cum += t.duration_s ?? 0;
    seriesByTime.push({ t: +cum.toFixed(3), codes: t.total_codes });
  }
  const step = Math.max(1, Math.floor(pt.length / 500));
  const seriesByTest = pt.filter((_, i) => i % step === 0 || i === pt.length - 1).map((t) => ({ test: t.test, codes: t.total_codes, states: t.total_states }));

  let stateReach: Record<string, number> | null = null;
  if (d.events.length && d.events.every((e) => Array.isArray(e.states_reached))) {
    stateReach = {};
    for (const s of STATE_ORDER) stateReach[s] = d.events.filter((e) => e.states_reached!.includes(s)).length / d.events.length;
  }
  let ttfc: number | null | undefined = undefined;
  if (d.run && d.events.length) {
    const first = d.events.find((e) => e.kind === "crash");
    ttfc = first && d.run.started_ts ? first.ts - d.run.started_ts : null;
  }
  const mine = d.run ? crashes.filter((c) => d.run!.crash_dirs.includes(c.id)) : [];
  return {
    label: d.run ? shortId(d.run.id) : d.path ?? d.key,
    tests: r.tests_executed,
    codes: r.unique_response_codes,
    states: r.unique_states,
    hangs: r.hangs,
    crashCand: r.crashes_candidate,
    duration: r.duration_s,
    ips: r.duration_s ? r.tests_executed / r.duration_s : null,
    apiCalls: r.api_calls,
    ttfc,
    stateReach,
    outcomes,
    byState: [...st.entries()].map(([state, v]) => ({ state, ...v })).sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state)),
    byStrategy: [...sg.entries()].map(([strategy, v]) => ({ strategy, ...v })).sort((a, b) => b.tests - a.tests),
    codeFreq,
    replayed: mine.filter((c) => c.metadata.reproduced != null).length,
    reproduced: mine.filter((c) => c.metadata.reproduced === true).length,
    signatures: new Set(mine.map((c) => c.signature)).size,
    crashDirs: mine.length,
    seriesByTest,
    seriesByTime,
    usesLlm: d.run ? d.run.use_llm : null,
  };
}

function pick(list: Dataset[], mode: string) {
  return list.find((d) => d.mode === mode)?.key ?? "";
}

function DatasetSelect({ label, tone, value, onChange, options }: { label: string; tone: string; value: string; onChange: (v: string) => void; options: Dataset[] }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="label flex items-center gap-1.5"><span className={`h-2 w-2 rounded-sm ${tone}`} />{label}</span>
      <select className="input mono mt-1.5 text-[12px]" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">(none)</option>
        {options.map((d) => (
          <option key={d.key} value={d.key}>
            {d.source === "dashboard_run" ? `${shortId(d.run!.id)} · n=${d.run!.iterations} · ${fmtTime(d.run!.finished_at)}` : `${d.path} (CLI output, ${fmtTime(d.modified_at)})`}
          </option>
        ))}
      </select>
    </label>
  );
}

function pct(x: number) { return `${(x * 100).toFixed(1)}%`; }
function cell(v: number | string | null | undefined, unit = "") {
  if (v === undefined) return <span className="text-ink-500" title="Not measurable for this dataset">n/a</span>;
  if (v === null) return <span className="text-ink-300">none</span>;
  return <span className="mono text-ink-100">{v}{unit}</span>;
}

export default function Evaluation() {
  const ds = useAsync(api.datasets, []);
  const crashes = useAsync(api.crashes, []);
  const grammar = useAsync(api.grammar, []);
  const [aKey, setA] = useState("");
  const [bKey, setB] = useState("");
  const list = ds.data?.datasets ?? [];
  const pf = list.filter((d) => d.mode === "protofuzz");
  const bl = list.filter((d) => d.mode === "baseline");
  useEffect(() => {
    if (ds.data) {
      setA((v) => v || pick(list, "protofuzz"));
      setB((v) => v || pick(list, "baseline"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds.data]);

  const a = useAsync(() => (aKey ? api.dataset(aKey) : Promise.resolve(null)), [aKey]);
  const b = useAsync(() => (bKey ? api.dataset(bKey) : Promise.resolve(null)), [bKey]);
  const cr = useMemo(() => crashes.data?.crashes ?? [], [crashes.data]);
  const A = useMemo(() => (a.data ? compute(a.data, cr) : null), [a.data, cr]);
  const B = useMemo(() => (b.data ? compute(b.data, cr) : null), [b.data, cr]);
  const fb = grammar.data?.grammars.find((g) => g.provenance === "fallback");
  const gen = grammar.data?.grammars.find((g) => g.provenance === "llm_generated");

  const warnings: string[] = [];
  if (A && B) {
    if (A.tests !== B.tests) warnings.push(`Different budgets: ${A.tests} vs ${B.tests} test cases. Compare the curves at equal x, not the final totals.`);
    if (a.data?.run && b.data?.run && a.data.run.use_llm !== b.data.run.use_llm) warnings.push("Grammar source differs (one run requested Claude extraction, the other --no-llm).");
    if (!a.data?.run || !b.data?.run) warnings.push("At least one dataset is a raw CLI results file. Its configuration and per-test state data are not recorded, so some metrics are n/a.");
  }

  const merged = useMemo(() => {
    const am = new Map(A?.seriesByTest.map((p) => [p.test, p]) ?? []);
    const bm = new Map(B?.seriesByTest.map((p) => [p.test, p]) ?? []);
    const keys = [...new Set([...am.keys(), ...bm.keys()])].sort((x, y) => x - y);
    let la: { codes: number; states: number } | undefined;
    let lb: typeof la;
    return keys.map((k) => {
      la = am.get(k) ?? la;
      lb = bm.get(k) ?? lb;
      const inA = !!A && k <= A.tests;
      const inB = !!B && k <= B.tests;
      return { test: k, gCodes: inA ? la?.codes : undefined, bCodes: inB ? lb?.codes : undefined,
        gStates: inA ? la?.states : undefined, bStates: inB ? lb?.states : undefined };
    });
  }, [A, B]);

  const loadingAny = ds.loading || a.loading || b.loading;

  return (
    <>
      <PageHeader kicker="Research" title="Benchmark & Research Evaluation"
        description="Grammar-guided PROTOFUZZ against the random-mutation baseline, along the proposal's axes: effectiveness, progress signal, state-machine reach, grammar quality, efficiency and reproducibility. Every value is computed from real results files. Metrics the backend does not collect are marked as such." />

      <div className="space-y-5">
        <ErrorBanner error={ds.error} onRetry={ds.reload} />
        <Panel title="Experiment selection" icon={GitCompare}>
          {ds.data && !list.length ? (
            <EmptyState icon={BarChart3} title="No live experiment results yet" action={<Link to="/control?mode=protofuzz" className="btn-primary">Open Control Center</Link>}>
              This page compares <span className="mono">--run</span> and <span className="mono">--baseline</span> results. Run both against vsftpd with the same iteration count (e.g. 500 each). Offline demo runs are never used here.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-4 md:flex-row">
              <DatasetSelect label={`Grammar-guided (${pf.length})`} tone="bg-emerald-400" value={aKey} onChange={setA} options={pf} />
              <DatasetSelect label={`Random baseline (${bl.length})`} tone="bg-amber-400" value={bKey} onChange={setB} options={bl} />
            </div>
          )}
          {warnings.map((w) => <div key={w} className="mt-3"><Notice tone="amber" icon={AlertTriangle}>{w}</Notice></div>)}
          {(a.error || b.error) && <div className="mt-3"><ErrorBanner error={a.error ?? b.error} /></div>}
        </Panel>

        {loadingAny && list.length > 0 && !A && !B && <Loading label="Loading results…" />}

        {(A || B) && (
          <>
            <Panel title="Summary" icon={Scale} bodyClass="p-0" subtitle="Side-by-side, straight from results_<mode>.json and the per-test records">
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr><th>Metric</th><th className="text-emerald-300">Grammar-guided {A ? `· ${A.label}` : ""}</th><th className="text-amber-300">Baseline {B ? `· ${B.label}` : ""}</th><th>Definition</th></tr>
                  </thead>
                  <tbody>
                    {([
                      ["Test cases executed", A?.tests, B?.tests, "tests_executed"],
                      ["Distinct reply codes", A?.codes.length, B?.codes.length, "unique_response_codes: response-code diversity"],
                      ["Distinct protocol states", A?.states.length, B?.states.length, "unique_states reached by the state tracker"],
                      ["Crash candidates", A?.crashCand, B?.crashCand, "abnormal outcome + server unreachable afterwards"],
                      ["Hang candidates", A?.hangs, B?.hangs, "abnormal outcome with server still alive"],
                      ["Time to first crash candidate", A ? (A.ttfc == null ? A.ttfc : fmtDuration(A.ttfc)) : undefined, B ? (B.ttfc == null ? B.ttfc : fmtDuration(B.ttfc)) : undefined, "wall-clock from run start (dashboard runs only)"],
                      ["Duration", A && fmtDuration(A.duration), B && fmtDuration(B.duration), "duration_s"],
                      ["Throughput", A?.ips?.toFixed(2), B?.ips?.toFixed(2), "test cases per second"],
                      ["Claude API calls", A?.apiCalls, B?.apiCalls, "plateau-feedback calls counted by main.py (extraction calls not counted)"],
                    ] as [string, number | string | null | undefined, number | string | null | undefined, string][]).map(([k, x, y, d]) => (
                      <tr key={k}><td className="text-ink-200">{k}</td><td>{A ? cell(x) : cell(undefined)}</td><td>{B ? cell(y) : cell(undefined)}</td><td className="text-[12px] text-ink-400">{d}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {A && B && (
                <div className="border-t border-ink-800 p-4">
                  <Notice icon={Info} title="Reading this comparison">
                    In this pair of runs the grammar-guided fuzzer observed <b className="mono">{A.codes.length}</b> distinct reply codes and <b className="mono">{A.states.length}</b> states, against <b className="mono">{B.codes.length}</b> and <b className="mono">{B.states.length}</b> for the baseline.
                    {" "}One pair of runs is not statistically conclusive. Repeat each mode several times at equal budgets before claiming either approach is better.
                  </Notice>
                </div>
              )}
            </Panel>

            <div className="grid gap-5 xl:grid-cols-2">
              <Panel title="Progress signal over iterations" icon={TrendingUp} subtitle="Cumulative distinct reply codes (solid) and states (dashed)">
                <div className="h-72">
                  <ResponsiveContainer>
                    <LineChart data={merged} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                      <CartesianGrid {...CHART.grid} />
                      <XAxis dataKey="test" type="number" domain={["dataMin", "dataMax"]} {...CHART.axis} />
                      <YAxis allowDecimals={false} {...CHART.axis} />
                      <Tooltip content={<TooltipBox labelPrefix="test #" />} />
                      <Legend {...CHART.legend} />
                      {A && <Line type="stepAfter" dataKey="gCodes" name="grammar · codes" stroke={CHART.c.grammar} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />}
                      {B && <Line type="stepAfter" dataKey="bCodes" name="baseline · codes" stroke={CHART.c.baseline} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />}
                      {A && <Line type="stepAfter" dataKey="gStates" name="grammar · states" stroke={CHART.c.grammar} strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />}
                      {B && <Line type="stepAfter" dataKey="bStates" name="baseline · states" stroke={CHART.c.baseline} strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
              <Panel title="Progress signal over fuzzing time" icon={TrendingUp} subtitle="Distinct reply codes vs cumulative session time (sum of per-test duration_s)">
                <div className="h-72">
                  <ResponsiveContainer>
                    <LineChart margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                      <CartesianGrid {...CHART.grid} />
                      <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(v: number) => `${Math.round(v)}s`} {...CHART.axis} />
                      <YAxis allowDecimals={false} {...CHART.axis} />
                      <Tooltip content={<TooltipBox labelPrefix="t = " />} />
                      <Legend {...CHART.legend} />
                      {A && <Line data={A.seriesByTime} type="stepAfter" dataKey="codes" name="grammar-guided" stroke={CHART.c.grammar} dot={false} strokeWidth={2} isAnimationActive={false} />}
                      {B && <Line data={B.seriesByTime} type="stepAfter" dataKey="codes" name="baseline" stroke={CHART.c.baseline} dot={false} strokeWidth={2} isAnimationActive={false} />}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              <Panel title="State-machine reach" icon={Layers} subtitle="Share of generated sequences that reached each protocol state">
                {A?.stateReach || B?.stateReach ? (
                  <div className="h-72">
                    <ResponsiveContainer>
                      <BarChart data={STATE_ORDER.map((s) => ({ s, g: A?.stateReach ? +(A.stateReach[s] * 100).toFixed(1) : undefined, b: B?.stateReach ? +(B.stateReach[s] * 100).toFixed(1) : undefined }))} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                        <CartesianGrid {...CHART.grid} />
                        <XAxis dataKey="s" {...CHART.axis} tickFormatter={(v: string) => STATE_SHORT[v] ?? v} interval={0} />
                        <YAxis domain={[0, 100]} unit="%" {...CHART.axis} />
                        <Tooltip content={<TooltipBox unit="%" />} />
                        <Legend {...CHART.legend} iconType="square" />
                        {A?.stateReach && <Bar dataKey="g" name="grammar-guided" fill={CHART.c.grammar} radius={[3, 3, 0, 0]} />}
                        {B?.stateReach && <Bar dataKey="b" name="baseline" fill={CHART.c.baseline} radius={[3, 3, 0, 0]} />}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <Unavailable label="Per-sequence state reach" reason="The selected datasets have no per-test states_reached records. results_<mode>.json stores only cumulative totals."
                    needs="Run the experiment from this dashboard. It passes --progress-file, which records states_reached per test case." />
                )}
                <p className="mt-2 text-[11.5px] text-ink-400">CONN=CONNECTED · USER=USER_SENT · AUTH=AUTHENTICATED · XFER_RDY=TRANSFER_READY · XFER=TRANSFER. TRANSFER is declared in the grammar, but no transition targets it, so the tracker cannot reach it.</p>
              </Panel>
              <Panel title="Rejections & failures by protocol stage" icon={Bug} subtitle="Grouped by the state of the mutated command (per_test.state). Baseline mutations have no state (N/A)." bodyClass="p-0">
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead><tr><th>Mode</th><th>Stage</th><th className="text-right">Tests</th><th className="text-right">Any 5xx reply</th><th className="text-right">Abnormal outcome</th></tr></thead>
                    <tbody>
                      {([["grammar", A], ["baseline", B]] as const).flatMap(([n, M]) => (M?.byState ?? []).map((r) => (
                        <tr key={n + r.state}>
                          <td><Badge tone={n === "grammar" ? "emerald" : "amber"}>{n}</Badge></td>
                          <td className="mono text-[12px] text-ink-200">{r.state}</td>
                          <td className="mono text-right">{r.tests}</td>
                          <td className="mono text-right text-ink-200">{pct(r.rej5xx / r.tests)}</td>
                          <td className="mono text-right text-ink-200">{pct(r.abnormal / r.tests)}</td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              <Panel title="Reply-code frequency" icon={BarChart3} subtitle="How often each FTP reply code was observed across all test cases">
                {(() => {
                  const codes = [...new Set([...Object.keys(A?.codeFreq ?? {}), ...Object.keys(B?.codeFreq ?? {})])].sort();
                  return codes.length ? (
                    <div className="h-72">
                      <ResponsiveContainer>
                        <BarChart data={codes.map((c) => ({ c, g: A?.codeFreq[c] ?? 0, b: B?.codeFreq[c] ?? 0 }))} margin={{ top: 8, right: 12, bottom: 0, left: -6 }}>
                          <CartesianGrid {...CHART.grid} />
                          <XAxis dataKey="c" {...CHART.axis} />
                          <YAxis allowDecimals={false} {...CHART.axis} />
                          <Tooltip content={<TooltipBox labelPrefix="code " />} />
                          <Legend {...CHART.legend} iconType="square" />
                          {A && <Bar dataKey="g" name="grammar-guided" fill={CHART.c.grammar} radius={[3, 3, 0, 0]} />}
                          {B && <Bar dataKey="b" name="baseline" fill={CHART.c.baseline} radius={[3, 3, 0, 0]} />}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <p className="text-[12.5px] text-ink-300">No reply codes recorded.</p>;
                })()}
              </Panel>
              <Panel title="Per-strategy contribution (grammar-guided)" icon={ScrollText} bodyClass="p-0">
                {A?.byStrategy.length ? (
                  <div className="max-h-80 overflow-auto">
                    <table className="table">
                      <thead><tr><th>Strategy</th><th className="text-right">Tests</th><th className="text-right">New codes</th><th className="text-right">5xx rate</th><th className="text-right">Abnormal</th></tr></thead>
                      <tbody>
                        {A.byStrategy.map((s) => (
                          <tr key={s.strategy}>
                            <td className="mono text-[12px] text-ink-100">{s.strategy}</td>
                            <td className="mono text-right">{s.tests}</td>
                            <td className="mono text-right text-emerald-300">{s.newCodes}</td>
                            <td className="mono text-right">{pct(s.rej5xx / s.tests)}</td>
                            <td className="mono text-right">{s.abnormal}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <div className="p-4 text-[12.5px] text-ink-300">Select a grammar-guided dataset.</div>}
              </Panel>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <Panel title="Bug-finding effectiveness" icon={Bug}>
                <ul className="space-y-2 text-[12.5px]">
                  {([["Grammar-guided", A], ["Baseline", B]] as const).map(([n, M]) => M && (
                    <li key={n} className="rounded border border-ink-700 p-2.5">
                      <div className="mb-1 font-medium text-ink-100">{n}</div>
                      <div className="text-ink-300">Crash dirs captured: <span className="mono text-ink-100">{M.crashDirs}</span> · unique signatures: <span className="mono text-ink-100">{M.signatures}</span></div>
                      <div className="text-ink-300">Replayed: <span className="mono text-ink-100">{M.replayed}</span> · reproduced: <span className="mono text-ink-100">{M.reproduced}</span>{M.replayed ? ` (${pct(M.reproduced / M.replayed)})` : ""}</div>
                    </li>
                  ))}
                </ul>
                <div className="mt-3"><Unavailable label="Stack-trace deduplication" reason="No stack traces or core dumps are captured. Signatures group by outcome, error type, strategy and state only."
                  needs="Run vsftpd under gdb, or enable core dumps, and store backtraces in crashes/crash_NNN/." /></div>
              </Panel>
              <Panel title="Grammar quality" icon={ScrollText}>
                <ul className="space-y-2 text-[12.5px] text-ink-300">
                  <li>Fallback grammar: {fb ? <Badge tone={fb.valid ? "emerald" : "red"} pulse={false}>{fb.valid ? "valid" : "invalid"}</Badge> : "…"} <span className="mono">{fb?.stats?.commands} rules</span></li>
                  <li>Claude-generated grammar: {gen?.exists ? <Badge tone={gen.valid ? "emerald" : "red"} pulse={false}>{gen.valid ? "valid" : "invalid"}</Badge> : <Badge tone="slate">not generated</Badge>}</li>
                  <li>Grammar requested by selected runs: {[A, B].filter(Boolean).map((M) => <span key={M!.label} className="mono mr-2 text-ink-100">{M!.label}: {M!.usesLlm == null ? "unknown" : M!.usesLlm ? "Claude (cache→API→fallback)" : "--no-llm fallback"}</span>)}</li>
                </ul>
                <div className="mt-3 space-y-2">
                  <GrammarProv entries={grammar.data?.grammars} />
                  <Unavailable label="RFC spot-check results" reason="No spot-check comparing grammar fields, types and ranges against RFC 959 has been recorded."
                    needs="A recorded manual review, e.g. docs/grammar_spotcheck.json listing each sampled command and its verdict." />
                </div>
              </Panel>
              <Panel title="Efficiency & reproducibility" icon={Gauge}>
                <ul className="space-y-1.5 text-[12.5px] text-ink-300">
                  {([["Grammar-guided", A], ["Baseline", B]] as const).map(([n, M]) => M && (
                    <li key={n}><span className="text-ink-100">{n}:</span> {M.ips?.toFixed(2) ?? "—"} tests/s · {fmtDuration(M.duration)} · {M.apiCalls} API call(s){M.crashCand ? ` · ${(M.apiCalls / M.crashCand).toFixed(2)} calls/crash cand.` : ""}</li>
                  ))}
                </ul>
                <div className="mt-3 space-y-2">
                  <Unavailable label="Grammar-extraction API calls" reason="extractor.py retries up to 3 times but does not record its call count. Only plateau-feedback calls are counted."
                    needs="Persist a call counter, e.g. in grammar/.cache/meta.json." />
                  <Unavailable label="Distinct server log lines" reason="ProgressSignal supports log lines, but the harness never supplies vsftpd logs (logs.txt reads NOT CAPTURED)."
                    needs="Enable vsftpd_log_file / log_ftp_protocol=YES and tail the log per test case." />
                </div>
              </Panel>
            </div>
          </>
        )}

        <Panel title="Metric catalogue" icon={Info} subtitle="What the proposal asks for, and whether the current backend can measure it">
          <div className="grid gap-x-6 gap-y-2 text-[12.5px] md:grid-cols-2">
            {[
              ["Unique crashes / hangs", "measured", "RunStats.crashes_candidate, .hangs"],
              ["Time to first crash", "dashboard runs", "progress.jsonl timestamps"],
              ["Crash dedup by stack trace", "not collected", "no backtraces captured"],
              ["Response-code diversity over time", "measured", "per_test.total_codes"],
              ["Distinct log lines", "not collected", "harness supplies no server log"],
              ["States reached (cumulative)", "measured", "per_test.total_states"],
              ["Share of sequences reaching each state", "dashboard runs", "progress.jsonl states_reached"],
              ["Grammar validation / provenance", "measured", "validator.py, grammar files"],
              ["RFC spot-check", "not recorded", "manual review not stored"],
              ["Claude calls per crash / plateau", "partial", "plateau calls only"],
              ["Reproducibility rate", "measured after replay", "crash metadata.reproduced"],
              ["crashes_confirmed field", "always 0", "replay.py updates metadata, not results JSON"],
            ].map(([m, s, src]) => (
              <div key={m} className="flex items-center justify-between gap-3 border-b border-ink-800 py-1.5">
                <span className="text-ink-200">{m}</span>
                <span className="flex items-center gap-2 text-right"><span className="hidden text-[11.5px] text-ink-400 lg:inline">{src}</span>
                  <Badge tone={s === "measured" ? "emerald" : s.includes("not") || s.includes("always") ? "slate" : "cyan"}>{s}</Badge></span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}

function GrammarProv({ entries }: { entries?: GrammarEntry[] }) {
  if (!entries) return null;
  return (
    <div className="rounded border border-ink-700 p-2.5 text-[12px] text-ink-300">
      {entries.map((e) => (
        <div key={e.provenance} className="flex justify-between gap-2"><span className="mono">{e.path}</span><span>{e.exists ? (e.valid ? "valid" : "invalid") : "absent"}</span></div>
      ))}
    </div>
  );
}
