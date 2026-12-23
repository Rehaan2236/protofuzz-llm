import { ArrowRight, Braces, CheckCircle2, Copy, FileJson, GitBranch, Search, ShieldAlert, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { GrammarCommand, GrammarEntry } from "../api/types";
import { useToast } from "../components/feedback";
import { JsonView } from "../components/JsonView";
import { Badge, EmptyState, ErrorBanner, KV, Loading, Notice, PageHeader, Panel, Stat, Tabs } from "../components/ui";
import { codeTone, fmtTime } from "../lib/format";
import { useAsync } from "../lib/hooks";

const PROV: Record<GrammarEntry["provenance"], { label: string; tone: "emerald" | "cyan" | "violet" }> = {
  fallback: { label: "Hand-written fallback (committed)", tone: "emerald" },
  llm_generated: { label: "Claude-generated (validated)", tone: "cyan" },
  llm_cache: { label: "Claude extractor cache", tone: "violet" },
};

function RuleCard({ name, cmd, q }: { name: string; cmd: GrammarCommand; q: string }) {
  const fields = Object.entries(cmd.fields ?? {});
  const hl = (s: string) => {
    if (!q) return s;
    const i = s.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return s;
    return <>{s.slice(0, i)}<mark className="rounded bg-amber-400/25 text-amber-100">{s.slice(i, i + q.length)}</mark>{s.slice(i + q.length)}</>;
  };
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-850/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="mono rounded bg-ink-800 px-2 py-0.5 text-[13px] font-medium text-cyan-200">{hl(name)}</span>
          <span className="mono text-[12.5px] text-ink-200">{hl(cmd.syntax)}</span>
        </div>
        <div className="flex flex-wrap gap-1">{(cmd.success_codes ?? []).map((c) => <Badge key={c} tone={codeTone(c)} mono title="success code">{c}</Badge>)}</div>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <div className="label mb-1.5">Fields</div>
          {fields.length ? (
            <table className="table">
              <tbody>
                {fields.map(([f, s]) => (
                  <tr key={f}>
                    <td className="mono !px-2 text-[12px] text-ink-100">{hl(f)}{s.required ? <span className="text-red-300">*</span> : ""}</td>
                    <td className="!px-2"><Badge tone="slate" mono>{s.type}</Badge></td>
                    <td className="mono !px-2 text-[11.5px] text-ink-300">
                      {s.type === "enum" ? `{${(s.values ?? []).join(" | ")}}` : s.min_length != null || s.max_length != null ? `len ${s.min_length ?? 0}..${s.max_length ?? "∞"}` : ""}
                      {s.default !== undefined && <span className="text-ink-400"> · default "{s.default}"</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-[12px] text-ink-400">No arguments</p>}
        </div>
        <div className="space-y-2.5">
          <div>
            <div className="label mb-1.5">Valid in states</div>
            <div className="flex flex-wrap gap-1">{cmd.valid_states.map((s) => <Badge key={s} tone="slate" mono>{hl(s)}</Badge>)}</div>
          </div>
          <div>
            <div className="label mb-1.5">Transitions (reply → state)</div>
            {Object.keys(cmd.transitions ?? {}).length ? (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(cmd.transitions).map(([c, s]) => (
                  <span key={c} className="mono inline-flex items-center gap-1 text-[11.5px]"><Badge tone={codeTone(c)} mono>{c}</Badge><ArrowRight className="h-3 w-3 text-ink-500" /><span className="text-ink-200">{s}</span></span>
                ))}
              </div>
            ) : <p className="text-[12px] text-ink-400">No state change</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function GrammarPage() {
  const g = useAsync(api.grammar, []);
  const toast = useToast();
  const [which, setWhich] = useState<GrammarEntry["provenance"]>("fallback");
  const [view, setView] = useState<"rules" | "states" | "json">("rules");
  const [q, setQ] = useState("");
  const entry = g.data?.grammars.find((x) => x.provenance === which);
  const data = entry?.data;

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return Object.entries(data.commands).filter(([n, c]) => !needle || JSON.stringify([n, c]).toLowerCase().includes(needle));
  }, [data, q]);

  const edges = useMemo(() => {
    if (!data) return [];
    const out: { from: string; cmd: string; code: string; to: string }[] = [];
    for (const [n, c] of Object.entries(data.commands))
      for (const [code, to] of Object.entries(c.transitions ?? {}))
        for (const from of c.valid_states) out.push({ from, cmd: n, code, to });
    return out;
  }, [data]);

  if (g.error) return <><PageHeader title="Grammar Explorer" /><ErrorBanner error={g.error} onRetry={g.reload} /></>;
  if (!g.data) return <><PageHeader title="Grammar Explorer" /><Loading /></>;

  return (
    <>
      <PageHeader kicker="Fuzzer internals" title="Grammar Explorer"
        description="Inspect the machine-readable FTP grammar that drives the state machine, seed generator and mutation engine. Read-only: nothing here modifies grammar files."
        actions={<Link to="/mutations" className="btn-ghost">Generate seeds from grammar <ArrowRight className="h-4 w-4" /></Link>} />

      <div className="space-y-5">
        <div className="grid gap-3 md:grid-cols-3">
          {g.data.grammars.map((e) => (
            <button key={e.provenance} onClick={() => e.exists && setWhich(e.provenance)} disabled={!e.exists}
              className={`panel p-4 text-left transition-colors disabled:cursor-default ${which === e.provenance ? "border-cyan-500/50 bg-cyan-500/[0.04]" : e.exists ? "hover:border-ink-500" : "opacity-60"}`}>
              <div className="flex items-center justify-between gap-2">
                <Badge tone={PROV[e.provenance].tone}>{PROV[e.provenance].label}</Badge>
                {!e.exists ? <Badge tone="slate">not present</Badge> : e.valid ? <Badge tone="emerald" pulse={false}>valid</Badge> : <Badge tone="red" pulse={false}>invalid</Badge>}
              </div>
              <div className="mono mt-2 text-[12px] text-ink-200">{e.path}</div>
              <p className="mt-1 text-[12px] leading-relaxed text-ink-300">{e.description}</p>
              {e.modified_at && <p className="mt-1 text-[11.5px] text-ink-400">modified {fmtTime(e.modified_at)}</p>}
            </button>
          ))}
        </div>

        {!g.data.grammars.find((x) => x.provenance === "llm_generated")?.exists && (
          <Notice title="No Claude-generated grammar yet" icon={GitBranch}>
            Every run so far has used the committed fallback grammar. To produce one, run <span className="mono">python -m src.grammar.extractor --rfc data/sample_rfc.txt</span> with an API key, or start a run with "Use Claude grammar" enabled. It then appears here with its validation result. {g.data.note}
          </Notice>
        )}

        {entry && data ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
              <Stat label="Validation" icon={entry.valid ? CheckCircle2 : XCircle} tone={entry.valid ? "emerald" : "red"} value={entry.valid ? "PASS" : "FAIL"} sub="src/grammar/validator.py" />
              <Stat label="Commands" value={entry.stats?.commands ?? 0} sub="rules" />
              <Stat label="States" value={entry.stats?.states ?? 0} />
              <Stat label="Fields" value={entry.stats?.fields ?? 0} />
              <Stat label="Transitions" value={entry.stats?.transitions ?? 0} />
              <Stat label="Enum values" value={entry.stats?.enum_values ?? 0} sub="alternatives" />
            </div>

            {!!entry.errors?.length && (
              <Panel title="Validation errors" icon={ShieldAlert}>
                <ul className="mono space-y-1 text-[12px] text-red-300">{entry.errors.map((e, i) => <li key={i}>• {e}</li>)}</ul>
              </Panel>
            )}

            <Panel title={<span className="flex items-center gap-2">{data.protocol} grammar · RFC {data.rfc ?? "?"}</span>} icon={Braces}
              subtitle={data.description}
              actions={
                <>
                  <Tabs value={view} onChange={setView} tabs={[{ id: "rules", label: "Rules" }, { id: "states", label: "State machine" }, { id: "json", label: "JSON" }]} />
                  <button className="btn-ghost !py-1 text-[12px]" onClick={async () => { try { await navigator.clipboard.writeText(JSON.stringify(data, null, 2)); toast("success", "Grammar JSON copied"); } catch { toast("error", "Clipboard unavailable"); } }}>
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                </>
              }>
              {view !== "states" && (
                <div className="relative mb-4 max-w-md">
                  <Search className="absolute left-2.5 top-2 h-4 w-4 text-ink-400" />
                  <input className="input pl-8" placeholder="Filter by command, field, state, code…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter grammar rules" />
                </div>
              )}
              {view === "rules" && (
                filtered.length ? <div className="grid gap-3 xl:grid-cols-2">{filtered.map(([n, c]) => <RuleCard key={n} name={n} cmd={c} q={q.trim()} />)}</div>
                  : <EmptyState icon={Search} title="No rules match">Try a command verb (e.g. PASV), a state, or a reply code.</EmptyState>
              )}
              {view === "states" && (
                <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
                  <div>
                    <div className="label mb-2">Declared states</div>
                    <ol className="space-y-1.5">
                      {data.states.map((s, i) => (
                        <li key={s} className="mono flex items-center gap-2 rounded border border-ink-700 bg-ink-850 px-2.5 py-1.5 text-[12px] text-ink-100">
                          <span className="text-ink-500">{i}</span>{s}
                          {!edges.some((e) => e.to === s) && i > 0 && <Badge tone="amber">unreachable by transitions</Badge>}
                        </li>
                      ))}
                    </ol>
                    <KV items={[["Terminator", <span className="mono">{JSON.stringify(data.terminator)}</span>]]} />
                  </div>
                  <div>
                    <div className="label mb-2">Transitions derived from the grammar</div>
                    <table className="table">
                      <thead><tr><th>From</th><th>Command</th><th>Reply</th><th>To</th></tr></thead>
                      <tbody>
                        {edges.map((e, i) => (
                          <tr key={i}>
                            <td className="mono text-[12px] text-ink-300">{e.from}</td>
                            <td className="mono text-[12px] text-cyan-200">{e.cmd}</td>
                            <td><Badge tone={codeTone(e.code)} mono>{e.code}</Badge></td>
                            <td className="mono text-[12px] text-ink-100">{e.to}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {view === "json" && (
                <div className="max-h-[640px] overflow-auto rounded-md border border-ink-700 bg-ink-950 p-3 pl-6">
                  <JsonView value={data} openDepth={3} highlight={q.trim() || undefined} />
                </div>
              )}
            </Panel>
          </>
        ) : entry && !entry.exists ? (
          <EmptyState icon={FileJson} title={`${entry.path} does not exist`}>{entry.description}</EmptyState>
        ) : (
          <ErrorBanner error={new Error(entry?.errors?.join("; ") ?? "Grammar could not be parsed")} />
        )}
      </div>
    </>
  );
}
