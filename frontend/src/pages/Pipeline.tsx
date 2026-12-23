import { CircleDot, FileCode2, Info, Network } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../api/client";
import { Badge, ErrorBanner, KV, Notice, PageHeader, Panel } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { useAsync } from "../lib/hooks";
import { STAGES, type StageId } from "../lib/pipeline";

type Status = "active" | "evidenced" | "idle" | "unavailable";
const STATUS_META: Record<Status, { label: string; tone: "cyan" | "emerald" | "slate" | "amber"; stroke: string; fill: string }> = {
  active: { label: "Executing now", tone: "cyan", stroke: "#22d3ee", fill: "rgba(34,211,238,0.08)" },
  evidenced: { label: "Artifact on disk", tone: "emerald", stroke: "#34d399", fill: "rgba(52,211,153,0.05)" },
  idle: { label: "Not yet exercised", tone: "slate", stroke: "#3a4450", fill: "#0f1318" },
  unavailable: { label: "Unavailable", tone: "amber", stroke: "#b45309", fill: "rgba(251,191,36,0.04)" },
};

// Snake layout: row 1 L→R, row 2 R→L, row 3 L→R.
const W = 228, H = 76, COLS = [46, 336, 626, 916], ROWS = [28, 236, 444];
const POS: Record<StageId, [number, number]> = {
  rfc: [COLS[0], ROWS[0]], llm: [COLS[1], ROWS[0]], validate: [COLS[2], ROWS[0]], fsm: [COLS[3], ROWS[0]],
  seed: [COLS[3], ROWS[1]], mutate: [COLS[2], ROWS[1]], harness: [COLS[1], ROWS[1]], sut: [COLS[0], ROWS[1]],
  progress: [COLS[0], ROWS[2]], plateau: [COLS[1], ROWS[2]], crash: [COLS[2], ROWS[2]], report: [COLS[3], ROWS[2]],
};
const ORDER: StageId[] = ["rfc", "llm", "validate", "fsm", "seed", "mutate", "harness", "sut", "progress", "plateau", "crash", "report"];

function edgePath(a: StageId, b: StageId): string {
  const [ax, ay] = POS[a], [bx, by] = POS[b];
  if (ay === by) {
    const y = ay + H / 2;
    return ax < bx ? `M${ax + W} ${y} H${bx - 4}` : `M${ax} ${y} H${bx + W + 4}`;
  }
  const x = ax + W / 2;
  return `M${x} ${ay + H} V${by - 4}`;
}

export default function Pipeline() {
  const { health } = useApp();
  const g = useAsync(api.grammar, []);
  const runs = useAsync(api.runs, [], 4000);
  const crashes = useAsync(api.crashes, []);
  const seeds = useAsync(api.seeds, []);
  const results = useAsync(api.results, []);
  const strategies = useAsync(api.strategies, []);
  const active = health?.active_run;
  const ev = useAsync(() => (active && active.mode !== "demo" ? api.run(active.id) : Promise.resolve(null)), [active?.id], active ? 2000 : null);
  const [sel, setSel] = useState<StageId>("llm");

  const status = useMemo(() => {
    const out = {} as Record<StageId, { s: Status; why: string }>;
    const grams = g.data?.grammars ?? [];
    const fb = grams.find((x) => x.provenance === "fallback");
    const gen = grams.find((x) => x.provenance === "llm_generated");
    const all = runs.data?.runs ?? [];
    const liveDone = all.filter((r) => r.mode !== "demo" && r.status === "completed");
    const pfDone = liveDone.filter((r) => r.mode === "protofuzz");
    const demos = all.filter((r) => r.mode === "demo" && r.status === "completed").length;
    const nCr = crashes.data?.crashes.length ?? 0;
    const nRep = crashes.data?.crashes.filter((c) => c.metadata.reproduced != null).length ?? 0;
    const llmReady = !!health && health.llm.sdk_installed && health.llm.api_key_configured;
    const demoNote = demos ? `; exercised by ${demos} offline demo(s)` : "";

    const rfc = g.data?.rfc_inputs ?? [];
    out.rfc = rfc.length ? { s: "evidenced", why: rfc.map((r) => `${r.path} (${(r.size / 1024).toFixed(1)} KB)`).join(", ") } : { s: "idle", why: "No RFC text in data/." };
    out.llm = gen?.exists && gen.valid ? { s: "evidenced", why: `Validated Claude grammar on disk: ${gen.path}` }
      : llmReady ? { s: "idle", why: "Claude is available but no generated grammar exists yet. Enable 'Use Claude grammar' on a run." }
      : { s: "unavailable", why: "anthropic SDK or API key missing, so runs use the committed fallback grammar." };
    out.validate = fb ? { s: fb.valid ? "evidenced" : "unavailable", why: fb.valid ? `Fallback grammar passes validator${gen?.exists ? `; generated grammar ${gen.valid ? "passes" : "fails"}` : ""}` : `${fb.errors?.length} validation errors` } : { s: "idle", why: "Loading…" };
    out.fsm = { s: fb?.valid ? "evidenced" : "idle", why: `Grammar defines ${fb?.stats?.states ?? "?"} states / ${fb?.stats?.transitions ?? "?"} transitions${demoNote}` };
    out.seed = { s: (seeds.data?.seeds.length ?? 0) || demos || liveDone.length ? "evidenced" : "idle", why: `${seeds.data?.seeds.length ?? 0} saved seed file(s) in seeds/${demoNote}` };
    out.mutate = { s: "evidenced", why: `${strategies.data?.strategies.filter((s) => s.engine === "grammar").length ?? "?"} grammar-aware strategies registered in strategies.py${demoNote}` };
    out.harness = liveDone.length ? { s: "evidenced", why: `${liveDone.length} completed live/baseline run(s)` } : { s: "idle", why: "No live run has completed yet." };
    out.sut = health?.sut.reachable ? { s: "evidenced", why: "127.0.0.1:2121 accepts TCP connections now" } : { s: "unavailable", why: "127.0.0.1:2121 not reachable. Start vsftpd in WSL2." };
    out.progress = liveDone.length ? { s: "evidenced", why: `Progress totals recorded in ${liveDone.length} results file(s)${demoNote}` } : { s: demos ? "evidenced" : "idle", why: demos ? `Exercised on fixtures by ${demos} demo(s); no live data yet` : "No runs yet." };
    const calls = pfDone.reduce((a, r) => a + (r.summary.api_calls ?? 0), 0);
    out.plateau = pfDone.length ? { s: "evidenced", why: `${pfDone.length} grammar-guided run(s); ${calls} plateau feedback API call(s)` } : { s: "idle", why: "Runs only in grammar-guided live mode." };
    out.crash = nCr ? { s: "evidenced", why: `${nCr} crash candidate dir(s); ${nRep} replayed` } : { s: liveDone.length ? "evidenced" : "idle", why: liveDone.length ? "Classifier ran on every live test; no crash candidates captured." : "No live runs yet." };
    const exp = results.data?.exports.length ?? 0;
    out.report = exp ? { s: "evidenced", why: `${exp} result/export file(s) in results/` } : { s: "idle", why: "No results files yet." };

    // Only mark stages "active" when the live loop is demonstrably producing per-test records.
    const evTotal = ev.data?.events_total ?? 0;
    if (active && active.mode !== "demo" && active.status === "running" && evTotal > 0) {
      const loop: StageId[] = ["fsm", "mutate", "harness", "sut", "progress", "crash"];
      if (active.mode === "protofuzz") loop.push("plateau");
      for (const id of loop) out[id] = { s: "active", why: `Main loop of ${active.id}: ${evTotal} test case(s) recorded so far` };
    }
    return out;
  }, [g.data, runs.data, crashes.data, seeds.data, results.data, strategies.data, health, ev.data, active]);

  const stage = STAGES.find((s) => s.id === sel)!;
  const st = status[sel];
  const loopActive = status.plateau?.s === "active";

  return (
    <>
      <PageHeader kicker="Fuzzer internals" title="Architecture & Pipeline"
        description="The closed-loop system from proposal Figure 1, mapped to the modules that implement it. A stage is highlighted as executing only when an active run is producing per-test records. Otherwise its status reflects artifacts on disk." />
      <ErrorBanner error={g.error ?? runs.error} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="System architecture" icon={Network} bodyClass="p-3"
          actions={<div className="hidden flex-wrap gap-1.5 md:flex">{(Object.keys(STATUS_META) as Status[]).map((k) => <Badge key={k} tone={STATUS_META[k].tone} pulse={k === "active" ? true : undefined}>{STATUS_META[k].label}</Badge>)}</div>}>
          <div className="grid-bg overflow-x-auto rounded-md">
            <svg viewBox="0 0 1190 560" className="min-w-[760px]" role="img" aria-label="PROTOFUZZ-LLM pipeline diagram">
              <defs>
                <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill="#5b6672" />
                </marker>
                <marker id="arrC" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill="#22d3ee" />
                </marker>
              </defs>
              {ORDER.slice(0, -1).map((a, i) => {
                const b = ORDER[i + 1];
                const on = status[a]?.s === "active" && status[b]?.s === "active";
                return (
                  <path key={a} d={edgePath(a, b)} fill="none" stroke={on ? "#22d3ee" : "#3a4450"} strokeWidth={on ? 2 : 1.5}
                    markerEnd={`url(#${on ? "arrC" : "arr"})`} strokeDasharray={on ? "6 4" : undefined} className={on ? "animate-flow" : undefined} />
                );
              })}
              {/* fallback grammar side-input into validation */}
              <path d={`M${COLS[2] + W / 2} 10 V${ROWS[0] - 4}`} stroke="#3a4450" strokeWidth={1.2} strokeDasharray="3 3" markerEnd="url(#arr)" />
              <text x={COLS[2] + W / 2 + 8} y={16} fill="#8792a0" fontSize={11}>fallback: grammar/ftp_grammar.json</text>
              {/* feedback loop: plateau → LLM */}
              <path d={`M${COLS[1] + W / 2 + 30} ${ROWS[2] + H} V548 H18 V172 H${COLS[1] + W / 2 + 30} V${ROWS[0] + H + 4}`} fill="none"
                stroke={loopActive ? "#22d3ee" : "#0e7490"} strokeWidth={1.8} strokeDasharray="7 5" markerEnd="url(#arrC)" className={loopActive ? "animate-flow" : undefined} />
              <rect x={150} y={160} width={258} height={22} rx={4} fill="#07090c" stroke="#164e63" />
              <text x={160} y={175} fill="#67e8f9" fontSize={11.5}>plateau → Claude: new seeds / strategies</text>

              {STAGES.map((s) => {
                const [x, y] = POS[s.id];
                const ss = status[s.id]?.s ?? "idle";
                const m = STATUS_META[ss];
                const isSel = sel === s.id;
                return (
                  <g key={s.id} transform={`translate(${x} ${y})`} onClick={() => setSel(s.id)} className="cursor-pointer" role="button" tabIndex={0}
                    aria-label={`${s.n}. ${s.title}: ${m.label}`} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(s.id)}>
                    <clipPath id={`clip-${s.id}`}><rect width={W - 8} height={H} /></clipPath>
                    <rect width={W} height={H} rx={8} fill={m.fill} stroke={isSel ? "#e2e8f0" : m.stroke} strokeWidth={isSel ? 1.8 : 1.2} />
                    <g clipPath={`url(#clip-${s.id})`}>
                      <text x={14} y={25} fill="#5b6672" fontSize={11} fontFamily="JetBrains Mono, monospace">{String(s.n).padStart(2, "0")}</text>
                      <text x={36} y={25} fill="#dde3ea" fontSize={13} fontWeight={600}>{s.short}</text>
                      <text x={14} y={45} fill="#8792a0" fontSize={11}>{s.summary.length > 34 ? `${s.summary.slice(0, 33)}…` : s.summary}</text>
                    </g>
                    <circle cx={18} cy={61} r={3.5} fill={m.stroke}>
                      {ss === "active" && <animate attributeName="opacity" values="1;0.3;1" dur="1.4s" repeatCount="indefinite" />}
                    </circle>
                    <text x={28} y={65} fill={ss === "idle" ? "#5b6672" : m.stroke} fontSize={10.5}>{m.label}</text>
                    {(s.id === "llm" || s.id === "plateau") && (
                      <g transform={`translate(${W - 56} 52)`}>
                        <rect width={46} height={17} rx={3} fill="rgba(34,211,238,0.12)" stroke="#155e75" />
                        <text x={23} y={12.5} fill="#67e8f9" fontSize={10} textAnchor="middle">Claude</text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="mt-2 px-1 text-[12px] text-ink-400">Click a stage for its module, inputs and outputs, and the evidence behind its status. Dashed cyan is the LLM feedback loop.</p>
        </Panel>

        <div className="space-y-5">
          <Panel title={`${String(stage.n).padStart(2, "0")} · ${stage.title}`} icon={CircleDot} actions={<Badge tone={STATUS_META[st?.s ?? "idle"].tone} pulse={st?.s === "active" ? true : undefined}>{STATUS_META[st?.s ?? "idle"].label}</Badge>}>
            <p className="text-[13px] leading-relaxed text-ink-200">{stage.detail}</p>
            <div className="mt-4">
              <KV items={[
                ["Module", <span className="mono text-[12px] text-cyan-200">{stage.module}</span>],
                ["Input", stage.inputs],
                ["Output", stage.outputs],
                ["Evidence", <span className="text-ink-200">{st?.why ?? "…"}</span>],
              ]} />
            </div>
          </Panel>
          <Notice title="Design rule" icon={Info}>
            The LLM produces only the grammar (stage 2) and plateau suggestions (stage 10). Both pass validators before anything uses them. The fuzzing core is deterministic Python, and the LLM never drives the harness directly.
          </Notice>
          <Notice tone="amber" title="Implementation note for the viva" icon={FileCode2}>
            In <span className="mono">src/main.py</span> a successful plateau feedback call increments <span className="mono">api_calls</span>, but the validated suggestions are not yet fed back into the seed pool. The loop is instrumented but not closed.
          </Notice>
        </div>
      </div>
    </>
  );
}
