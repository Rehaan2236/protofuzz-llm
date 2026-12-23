import { CheckCircle2, Dna, Play, Save, Send, Shuffle, Sprout, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type MutationBody } from "../api/client";
import type { ExecuteResponse, MutationResponse } from "../api/types";
import { ConfirmDialog, useToast } from "../components/feedback";
import { Badge, EmptyState, ErrorBanner, KV, Loading, Notice, PageHeader, Panel, Tabs } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { codeTone, outcomeTone, visible } from "../lib/format";
import { useAsync } from "../lib/hooks";

export default function Mutations() {
  const toast = useToast();
  const { health } = useApp();
  const strategies = useAsync(api.strategies, []);
  const seeds = useAsync(api.seeds, []);
  const grammars = useAsync(api.grammar, []);
  const [seed, setSeed] = useState<string>("");
  const [engine, setEngine] = useState<"grammar" | "baseline">("grammar");
  const [strategy, setStrategy] = useState<string>("");
  const [rng, setRng] = useState(0);
  const [grammar, setGrammar] = useState<"fallback" | "generated">("fallback");
  const [res, setRes] = useState<MutationResponse>();
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const [exec, setExec] = useState<ExecuteResponse>();
  const [confirm, setConfirm] = useState(false);
  const [saveName, setSaveName] = useState("mutation_001");
  const [seedName, setSeedName] = useState("seed_001");

  const genAvailable = !!grammars.data?.grammars.find((g) => g.provenance === "llm_generated" && g.exists && g.valid);
  const body: MutationBody = { seed: seed || null, engine, strategy: engine === "grammar" ? strategy || null : null, rng, grammar };

  const preview = async (b = body) => {
    setBusy(true);
    setErr(undefined);
    setExec(undefined);
    try {
      setRes(await api.mutate(b));
    } catch (e) {
      setErr(e as Error);
    } finally {
      setBusy(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void preview(); }, []);

  const saveSeed = async () => {
    try {
      const r = await api.createSeed({ name: seedName, grammar, save: true });
      toast("success", "Seed generated", `Saved to ${r.saved_to}`);
      await seeds.reload();
      setSeed(seedName);
    } catch (e) {
      toast("error", "Seed generation failed", (e as Error).message);
    }
  };

  const saveMutation = async () => {
    try {
      const r = await api.mutate({ ...body, save_as: saveName });
      setRes(r);
      toast("success", "Mutation saved", r.saved_to ?? "");
    } catch (e) {
      toast("error", "Save failed", (e as Error).message);
    }
  };

  const execute = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      const r = await api.execute({ ...body, confirm: true });
      setExec(r);
      toast(r.result.outcome === "NORMAL" ? "success" : "warn", `SUT replied: ${r.result.outcome}`, r.classification ? `${r.classification} candidate` : undefined);
    } catch (e) {
      toast("error", "Execution refused", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const strat = strategies.data?.strategies ?? [];
  const m = res?.mutation;

  return (
    <>
      <PageHeader kicker="Fuzzer internals" title="Seed & Mutation Explorer"
        description="Generate state-valid seeds and apply the real mutation strategies from src/mutation/strategies.py (or the random baseline). Previews are computed by the backend functions and send no traffic." />

      <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel title="Configuration" icon={Dna}>
            <div className="space-y-4">
              <div>
                <span className="label">Mutation engine</span>
                <div className="mt-1.5"><Tabs value={engine} onChange={setEngine} tabs={[{ id: "grammar", label: <span className="flex items-center gap-1.5"><Dna className="h-3.5 w-3.5" />Grammar-aware</span> }, { id: "baseline", label: <span className="flex items-center gap-1.5"><Shuffle className="h-3.5 w-3.5" />Random baseline</span> }]} /></div>
              </div>
              <label className="block">
                <span className="label">Seed</span>
                <select className="input mt-1.5" value={seed} onChange={(e) => setSeed(e.target.value)}>
                  <option value="">Fresh seed from grammar (in memory)</option>
                  {seeds.data?.seeds.map((s) => <option key={s.name} value={s.name}>seeds/{s.name}.json</option>)}
                </select>
              </label>
              <label className="block">
                <span className="label">Grammar</span>
                <select className="input mt-1.5" value={grammar} onChange={(e) => setGrammar(e.target.value as "fallback" | "generated")}>
                  <option value="fallback">Fallback: grammar/ftp_grammar.json</option>
                  <option value="generated" disabled={!genAvailable}>Claude-generated{genAvailable ? "" : " (not available)"}</option>
                </select>
              </label>
              {engine === "grammar" && (
                <label className="block">
                  <span className="label">Strategy</span>
                  <select className="input mono mt-1.5" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                    <option value="">random choice (chosen by rng)</option>
                    <optgroup label="field-level">{strat.filter((s) => s.engine === "grammar" && s.scope === "field").map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}</optgroup>
                    <optgroup label="sequence-level">{strat.filter((s) => s.scope === "sequence").map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}</optgroup>
                  </select>
                </label>
              )}
              <label className="block">
                <span className="label">RNG seed</span>
                <div className="mt-1.5 flex gap-2">
                  <input type="number" min={0} className="input mono" value={rng} onChange={(e) => setRng(Math.max(0, parseInt(e.target.value, 10) || 0))} />
                  <button className="btn-ghost" onClick={() => setRng(rng + 1)} title="Next rng">+1</button>
                </div>
                <span className="mt-1 block text-[11.5px] text-ink-400">Same seed and rng reproduce the same mutation. Live runs use rng = iteration index.</span>
              </label>
              <button className="btn-cyan w-full" onClick={() => void preview()} disabled={busy}><Play className="h-4 w-4" /> {busy ? "Working…" : "Preview mutation"}</button>
              <button className="btn-amber w-full" onClick={() => setConfirm(true)} disabled={busy || !res || !health?.sut.reachable || !!health?.active_run}
                title={!health?.sut.reachable ? "vsftpd not reachable" : health?.active_run ? "A run is active" : "Send this one sequence to 127.0.0.1:2121"}>
                <Send className="h-4 w-4" /> Execute once on local SUT
              </button>
              {!health?.sut.reachable && <p className="text-[11.5px] text-amber-300">Execution is disabled because vsftpd at 127.0.0.1:2121 is not reachable.</p>}
            </div>
          </Panel>

          <Panel title="Save artifacts" icon={Save}>
            <div className="space-y-3">
              <div className="flex gap-2">
                <input className="input mono" value={seedName} onChange={(e) => setSeedName(e.target.value)} aria-label="Seed name" />
                <button className="btn-ghost shrink-0" onClick={saveSeed}><Sprout className="h-4 w-4" /> Seed</button>
              </div>
              <div className="flex gap-2">
                <input className="input mono" value={saveName} onChange={(e) => setSaveName(e.target.value)} aria-label="Mutation name" />
                <button className="btn-ghost shrink-0" onClick={saveMutation} disabled={!res}><Save className="h-4 w-4" /> Mutation</button>
              </div>
              <p className="text-[11.5px] text-ink-400">Writes seeds/&lt;name&gt;.json or mutations/&lt;name&gt;.json using save_seed / save_mutation. Names: letters, digits, _ and -.</p>
            </div>
          </Panel>

          <Panel title={`Strategies (${strat.length})`} icon={Dna} bodyClass="p-2" subtitle={strategies.data?.source}>
            {strategies.data ? (
              <ul className="max-h-[420px] space-y-0.5 overflow-y-auto">
                {strat.map((s) => (
                  <li key={s.name}>
                    <button className={`w-full rounded-md px-2.5 py-2 text-left hover:bg-ink-850 ${(engine === "grammar" ? strategy === s.name : s.engine === "baseline") ? "bg-ink-800" : ""}`}
                      onClick={() => {
                        const b: MutationBody = s.engine === "baseline" ? { ...body, engine: "baseline", strategy: null } : { ...body, engine: "grammar", strategy: s.name };
                        setEngine(b.engine);
                        setStrategy(b.strategy ?? "");
                        void preview(b);
                      }}>
                      <div className="flex items-center gap-2">
                        <span className="mono text-[12.5px] text-ink-100">{s.name}</span>
                        <Badge tone={s.engine === "baseline" ? "amber" : s.scope === "sequence" ? "violet" : "cyan"}>{s.engine === "baseline" ? "baseline" : s.scope}</Badge>
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-ink-300">{s.description}</div>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <Loading />}
          </Panel>
        </div>

        <div className="space-y-5">
          <ErrorBanner error={err} />
          {!res && busy && <Loading label="Computing mutation…" />}
          {res && m && (
            <>
              <Panel title="Mutation provenance" icon={Dna}
                actions={<><Badge tone={res.engine === "baseline" ? "amber" : "cyan"}>{res.engine === "baseline" ? "random baseline" : "grammar-aware"}</Badge><Badge tone="slate" mono>rng={res.rng}</Badge></>}>
                <div className="grid gap-4 md:grid-cols-2">
                  <KV items={[
                    ["Strategy", <span className="mono text-amber-200">{m.strategy}</span>],
                    ["Scope", m.scope],
                    ["Target", <span className="mono">{m.target}</span>],
                    ["State at target", <span className="mono">{m.state}</span>],
                    ["Seed", <span className="mono">{res.seed_id}{seed ? ` (seeds/${seed}.json)` : " (fresh)"}</span>],
                    ["Saved", res.saved_to ? <span className="mono">{res.saved_to}</span> : "not saved"],
                  ]} />
                  {m.scope === "field" ? (
                    <div className="space-y-2">
                      <div><div className="label mb-1">Original</div><div className="mono break-all rounded border border-ink-700 bg-ink-950 p-2 text-[12px] text-ink-200">{visible(m.original, 300)}</div></div>
                      <div><div className="label mb-1">Mutated ({res.lengths.mutated[m.target_index]} bytes)</div><div className="mono break-all rounded border border-amber-500/30 bg-amber-500/[0.04] p-2 text-[12px] text-amber-100">{visible(m.mutated, 300)}</div></div>
                    </div>
                  ) : <Notice title="Sequence-level mutation">The command order or count changed. See the comparison below.</Notice>}
                </div>
                {res.strategy_fell_back && (
                  <div className="mt-3"><Notice tone="amber" title="Strategy fell back">"{res.requested_strategy}" did not apply to any command in this seed, so the mutator used extra_argument (behaviour of src/mutation/mutator.py).</Notice></div>
                )}
              </Panel>

              <Panel title="Original vs mutated sequence" icon={Shuffle} subtitle="Static checks compare each mutated line with the grammar's field constraints. State legality assumes nominal replies, the same assumption the seed generator makes." bodyClass="p-0">
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead><tr><th>#</th><th>Original</th><th>Mutated</th><th>Grammar check</th><th>State (assumed)</th></tr></thead>
                    <tbody>
                      {Array.from({ length: Math.max(m.original_sequence.length, m.mutated_sequence.length) }).map((_, i) => {
                        const o = m.original_sequence[i], x = m.mutated_sequence[i];
                        const changed = o !== x;
                        const c = res.static_checks[i], w = res.state_walk[i];
                        return (
                          <tr key={i} className={changed ? "bg-amber-500/[0.04]" : ""}>
                            <td className="mono text-ink-400">{i}</td>
                            <td className="mono max-w-[240px] break-all text-[12px] text-ink-300">{o !== undefined ? visible(o, 70) : <span className="text-ink-500">—</span>}</td>
                            <td className={`mono max-w-[260px] break-all text-[12px] ${changed ? "text-amber-200" : "text-ink-200"}`}>{x !== undefined ? visible(x, 70) : <span className="text-ink-500">—</span>}</td>
                            <td className="text-[11.5px]">
                              {c ? (c.conforms ? <span className="inline-flex items-center gap-1 text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />conforms</span>
                                : <div className="space-y-0.5">{c.issues.map((s, j) => <div key={j} className="flex items-start gap-1 text-amber-300"><XCircle className="mt-0.5 h-3 w-3 shrink-0" />{s}</div>)}</div>) : null}
                            </td>
                            <td className="mono whitespace-nowrap text-[11.5px]">
                              {w && (w.legal ? <span className="text-ink-300">{w.state_before} → {w.state_after}</span> : <span className="text-red-300">illegal in {w.state_before}</span>)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel title="Seed: state-machine walk" icon={Sprout} subtitle={`States reached: ${res.seed.states.join(" → ")}`} bodyClass="p-0">
                <div className="overflow-x-auto"><table className="table">
                  <thead><tr><th>#</th><th>Command</th><th>Rendered</th><th>State before</th><th>Assumed reply</th><th>State after</th></tr></thead>
                  <tbody>
                    {res.seed.commands.map((c, i) => (
                      <tr key={i}>
                        <td className="mono text-ink-400">{i}</td>
                        <td className="mono text-cyan-200">{c.command}</td>
                        <td className="mono text-[12px] text-ink-100">{c.raw}</td>
                        <td className="mono text-[11.5px] text-ink-300">{c.state_before}</td>
                        <td>{c.assumed_code && <Badge tone={codeTone(c.assumed_code)} mono>{c.assumed_code}</Badge>}</td>
                        <td className="mono text-[11.5px] text-ink-200">{c.state_after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </Panel>
            </>
          )}

          {exec ? (
            <Panel title="Live SUT response" icon={Send} actions={<><Badge tone={outcomeTone(exec.result.outcome)}>{exec.result.outcome}</Badge>{exec.classification && <Badge tone={exec.classification === "crash" ? "red" : "amber"}>{exec.classification} candidate</Badge>}<Badge tone="slate" mono>{exec.target}</Badge></>}>
              <table className="table">
                <thead><tr><th>#</th><th>Sent</th><th>Reply</th><th>State</th></tr></thead>
                <tbody>
                  {exec.result.steps.map((s) => (
                    <tr key={s.index}>
                      <td className="mono text-ink-400">{s.index}</td>
                      <td className="mono max-w-[300px] break-all text-[12px] text-cyan-200">{visible(s.raw_sent, 80)}</td>
                      <td className="text-[12px]"><Badge tone={codeTone(s.response_code)} mono>{s.response_code || "—"}</Badge> <span className="mono text-ink-300">{visible(s.response_raw, 90)}</span></td>
                      <td className="mono whitespace-nowrap text-[11.5px] text-ink-300">{s.state_before} → {s.state_after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 text-[12px] text-ink-300">
                Duration {exec.result.duration_s}s · states {exec.result.states_reached.join(" → ")}
                {exec.result.error && <div className="mono mt-1 text-amber-300">error: {exec.result.error}</div>}
                <div className="mt-1 text-ink-400">{exec.note}</div>
              </div>
            </Panel>
          ) : res && (
            <EmptyState icon={Send} title="No server response yet">
              Previews never touch the network. Use <b>Execute once on local SUT</b> to deliver this exact sequence to vsftpd at 127.0.0.1:2121 and see its real replies.
            </EmptyState>
          )}
        </div>
      </div>

      <ConfirmDialog open={confirm} title="Send one mutated sequence to vsftpd?" confirmLabel="Send to 127.0.0.1:2121" tone="amber" onConfirm={() => void execute()} onCancel={() => setConfirm(false)}>
        <p>The API regenerates this exact mutation server-side ({engine}, {engine === "grammar" ? strategy || "rng-chosen strategy" : "random_bytes"}, rng={rng}) and delivers it once through the existing harness to the isolated local SUT.</p>
        <p className="text-ink-300">No raw bytes are accepted from the browser. The target cannot be changed.</p>
      </ConfirmDialog>
    </>
  );
}
