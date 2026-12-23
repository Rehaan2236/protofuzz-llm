import { Bug, ExternalLink, FileText, Hourglass, RotateCcw, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, artifactUrl } from "../api/client";
import type { CrashMeta, CrashSummary } from "../api/types";
import { ConfirmDialog, useToast } from "../components/feedback";
import { Badge, Code, EmptyState, ErrorBanner, KV, Loading, Notice, PageHeader, Panel, Tabs } from "../components/ui";
import { useApp } from "../lib/AppContext";
import { codeTone, fmtTime, shortId, type Tone, visible } from "../lib/format";
import { useAsync } from "../lib/hooks";

type Cls = "confirmed" | "not_reproduced" | "candidate" | "hang";
const CLS: Record<Cls, { label: string; tone: Tone; desc: string }> = {
  confirmed: { label: "Reproducibly confirmed", tone: "red", desc: "Replay against the SUT reproduced the abnormal outcome." },
  not_reproduced: { label: "Not reproduced", tone: "amber", desc: "Replayed, but the outcome was normal. Likely flaky or state-dependent." },
  candidate: { label: "Crash candidate", tone: "red", desc: "Connection lost and server unreachable afterwards. Not yet replayed." },
  hang: { label: "Timeout / hang candidate", tone: "amber", desc: "Abnormal outcome while the server stayed reachable." },
};

function classify(m: CrashMeta): Cls {
  if (m.reproduced === true) return "confirmed";
  if (m.reproduced === false) return "not_reproduced";
  return m.kind === "hang" ? "hang" : "candidate";
}

function Detail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const d = useAsync(() => api.crash(id), [id]);
  const { health } = useApp();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<string>();
  const [tab, setTab] = useState<"seq" | "resp" | "report" | "log">("seq");

  const replay = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      const r = await api.replay(id);
      setOut(r.output);
      toast(r.reproduced ? "error" : r.reproduced === false ? "info" : "warn", r.reproduced ? "Reproduced" : r.reproduced === false ? "Not reproduced" : "Replay error", `exit code ${r.exit_code}`);
      await d.reload();
      onChanged();
    } catch (e) {
      toast("error", "Replay refused", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (d.error) return <ErrorBanner error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Loading />;
  const c = d.data, m = c.metadata, cls = classify(m);
  const seq = c.sequence?.mutated_sequence ?? c.sequence?.sequence ?? [];

  return (
    <div className="space-y-5">
      <Panel title={<span className="mono">{c.id}</span>} icon={Bug}
        actions={<><Badge tone={CLS[cls].tone} pulse={false}>{CLS[cls].label}</Badge>
          <button className="btn-amber !py-1 text-[12px]" disabled={busy || !health?.sut.reachable || !!health?.active_run} onClick={() => setConfirm(true)}
            title={!health?.sut.reachable ? "vsftpd not reachable" : health?.active_run ? "A run is active" : "Replay against 127.0.0.1:2121"}>
            <RotateCcw className="h-3.5 w-3.5" /> {busy ? "Replaying…" : "Replay"}
          </button></>}>
        <p className="mb-4 text-[12.5px] text-ink-300">{CLS[cls].desc}</p>
        <div className="grid gap-5 md:grid-cols-2">
          <KV items={[
            ["Anomaly type", m.kind ?? "—"],
            ["Outcome", <Badge tone="red">{m.outcome ?? "—"}</Badge>],
            ["Detected (UTC)", fmtTime(m.timestamp)],
            ["Seed", <span className="mono">{m.seed_id ?? "—"}</span>],
            ["Mutation strategy", <span className="mono text-amber-200">{m.mutation_strategy ?? "—"}</span>],
            ["State at fault", <span className="mono">{m.mutation_target_state ?? "—"}</span>],
          ]} />
          <KV items={[
            ["Replay status", m.reproduced == null ? "not yet replayed" : m.reproduced ? "REPRODUCED" : "not reproduced"],
            ["Replay outcome", m.replay_outcome ?? "—"],
            ["Signature", <span className="mono break-all text-[11.5px]">{c.signature}</span>],
            ["States reached", <span className="mono text-[11.5px]">{(m.states_reached ?? []).join(" → ") || "—"}</span>],
            ["Reply codes", <span className="flex flex-wrap gap-1">{(m.response_codes ?? []).map((x, i) => <Badge key={i} tone={codeTone(x)} mono>{x}</Badge>)}</span>],
            ["Artifacts", <span className="mono text-[11.5px]">{c.path}/</span>],
          ]} />
        </div>
        {m.error && <div className="mt-4"><div className="label mb-1">Error message</div><Code maxH="max-h-28">{m.error}</Code></div>}
        {!health?.sut.reachable && <div className="mt-3"><Notice tone="amber">Replay needs vsftpd running. Use <span className="mono">bash scripts/reset_sut.sh</span> in WSL2 for a clean instance (the dashboard cannot run sudo).</Notice></div>}
        {out && <div className="mt-4"><div className="label mb-1">Replay output</div><Code>{out}</Code></div>}
      </Panel>

      <Panel title="Evidence" icon={FileText} actions={<Tabs value={tab} onChange={setTab} tabs={[{ id: "seq", label: "Sequence" }, { id: "resp", label: "Responses" }, { id: "report", label: "Report" }, { id: "log", label: "Server log" }]} />}>
        {tab === "seq" && (seq.length ? (
          <ol className="mono space-y-1 text-[12px]">{seq.map((l, i) => <li key={i} className="break-all"><span className="mr-3 text-ink-500">{i}</span><span className="text-cyan-200">{visible(l, 300)}</span></li>)}</ol>
        ) : <p className="text-[12.5px] text-ink-300">sequence.json missing or empty.</p>)}
        {tab === "resp" && (c.responses?.length ? (
          <table className="table">
            <thead><tr><th>#</th><th>Sent</th><th>Reply</th><th>State</th></tr></thead>
            <tbody>{c.responses.map((s) => (
              <tr key={s.index}><td className="mono text-ink-400">{s.index}</td><td className="mono max-w-[280px] break-all text-[12px] text-cyan-200">{visible(s.raw_sent, 80)}</td>
                <td className="text-[12px]"><Badge tone={codeTone(s.response_code)} mono>{s.response_code}</Badge> <span className="mono text-ink-300">{visible(s.response_raw, 80)}</span></td>
                <td className="mono text-[11.5px] text-ink-300">{s.state_before} → {s.state_after}</td></tr>))}</tbody>
          </table>
        ) : <p className="text-[12.5px] text-ink-300">No completed steps were recorded before the failure. The connection broke on the first command or the banner.</p>)}
        {tab === "report" && (c.report ? <Code maxH="max-h-[520px]">{c.report}</Code> : <p className="text-[12.5px] text-ink-300">No report in reports/{c.id}.md.</p>)}
        {tab === "log" && (
          <>
            <Code>{c.logs ?? "logs.txt missing"}</Code>
            <p className="mt-2 text-[11.5px] text-ink-400">The backend writes no server log or stack trace for candidates (crash_detector.capture is called without server_log).</p>
          </>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {["sequence.json", "responses.json", "metadata.json", "logs.txt"].map((f) => (
            <a key={f} className="btn-ghost !py-1 text-[12px]" href={artifactUrl(`${c.path}/${f}`)} target="_blank" rel="noreferrer"><ExternalLink className="h-3 w-3" /> {f}</a>
          ))}
          {c.report_path && <a className="btn-ghost !py-1 text-[12px]" href={artifactUrl(c.report_path, true)}><FileText className="h-3 w-3" /> {c.report_path}</a>}
        </div>
      </Panel>

      <ConfirmDialog open={confirm} title={`Replay ${c.id}?`} confirmLabel="Replay against 127.0.0.1:2121" tone="amber" onConfirm={() => void replay()} onCancel={() => setConfirm(false)}>
        <p>This runs <span className="mono">python -m src.triage.replay {c.path}</span>, which resends the exact saved sequence ({seq.length} command{seq.length === 1 ? "" : "s"}) to the local SUT and records <span className="mono">reproduced</span> and <span className="mono">replay_outcome</span> in metadata.json. Then <span className="mono">src.triage.reporter</span> regenerates reports/{c.id}.md.</p>
        <p className="text-ink-300">For a trustworthy result, reset vsftpd first (<span className="mono">bash scripts/reset_sut.sh</span>). If the previous run crashed it, the replay would otherwise report SERVER_UNAVAILABLE.</p>
      </ConfirmDialog>
    </div>
  );
}

export default function Triage() {
  const { crashId } = useParams();
  const nav = useNavigate();
  const list = useAsync(api.crashes, [], 10000);
  const runs = useAsync(api.runs, []);
  const [filter, setFilter] = useState<"all" | Cls>("all");
  const [q, setQ] = useState("");
  const crashes = useMemo(() => list.data?.crashes ?? [], [list.data]);
  const shown = useMemo(() => crashes.filter((c) => (filter === "all" || classify(c.metadata) === filter) &&
    (!q || JSON.stringify(c.metadata).toLowerCase().includes(q.toLowerCase()))), [crashes, filter, q]);
  const sel = crashId ?? shown[0]?.id;
  const groups = useMemo(() => {
    const m = new Map<string, CrashSummary[]>();
    for (const c of crashes) m.set(c.signature ?? "?", [...(m.get(c.signature ?? "?") ?? []), c]);
    return m;
  }, [crashes]);
  const hangRuns = (runs.data?.runs ?? []).filter((r) => (r.summary.hangs ?? 0) > 0);

  return (
    <>
      <PageHeader kicker="Research" title="Crash & Anomaly Triage"
        description="Investigate crash candidates captured by src/triage/crash_detector.py, confirm them with deterministic replay, and read the generated reports. A finding counts only if it reproduces." />
      <ErrorBanner error={list.error} onRetry={list.reload} />
      {!list.data && !list.error ? <Loading /> : crashes.length === 0 ? (
        <div className="space-y-5">
          <EmptyState icon={ShieldCheck} title="No crash candidates captured">
            Live runs write a <span className="mono">crashes/crash_NNN/</span> directory (sequence, responses, metadata, logs) and a <span className="mono">reports/crash_NNN.md</span> whenever a test case drops the connection and leaves vsftpd unreachable. They appear here for replay. Finding nothing in a hardened vsftpd is a valid, reportable negative result.
          </EmptyState>
          <HangPanel runs={hangRuns} />
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
          <div className="space-y-5">
            <Panel title={`Findings (${crashes.length})`} icon={Bug} bodyClass="p-2">
              <div className="space-y-2 p-1">
                <div className="relative"><Search className="absolute left-2.5 top-2 h-4 w-4 text-ink-400" /><input className="input pl-8" placeholder="Search strategy, outcome, state…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search findings" /></div>
                <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as "all" | Cls)} aria-label="Filter by status">
                  <option value="all">All statuses</option>
                  {(Object.keys(CLS) as Cls[]).map((k) => <option key={k} value={k}>{CLS[k].label}</option>)}
                </select>
              </div>
              <ul className="mt-1 max-h-[520px] space-y-0.5 overflow-y-auto">
                {shown.map((c) => {
                  const k = classify(c.metadata);
                  return (
                    <li key={c.id}>
                      <button onClick={() => nav(`/triage/${c.id}`)} className={`w-full rounded-md px-2.5 py-2 text-left hover:bg-ink-850 ${sel === c.id ? "bg-ink-800" : ""}`}>
                        <div className="flex items-center justify-between gap-2"><span className="mono text-[12.5px] text-ink-100">{c.id}</span><Badge tone={CLS[k].tone}>{CLS[k].label}</Badge></div>
                        <div className="mono mt-0.5 truncate text-[11.5px] text-ink-300">{c.metadata.mutation_strategy} · {c.metadata.outcome} · {c.metadata.mutation_target_state}</div>
                      </button>
                    </li>
                  );
                })}
                {!shown.length && <li className="p-3 text-[12.5px] text-ink-300">No findings match the filter.</li>}
              </ul>
            </Panel>
            <Panel title={`Signatures (${groups.size})`} icon={Bug} subtitle="Heuristic: kind | outcome | error | strategy | state">
              <ul className="space-y-1.5 text-[12px]">
                {[...groups.entries()].map(([s, cs]) => (
                  <li key={s} className="flex items-start justify-between gap-2"><span className="mono break-all text-ink-300">{s}</span><Badge tone="slate" mono>×{cs.length}</Badge></li>
                ))}
              </ul>
            </Panel>
            <HangPanel runs={hangRuns} />
          </div>
          {sel ? <Detail key={sel} id={sel} onChanged={list.reload} /> : <EmptyState title="Select a finding" />}
        </div>
      )}
    </>
  );
}

function HangPanel({ runs }: { runs: { id: string; summary: { hangs?: number } }[] }) {
  return (
    <Panel title="Hang candidates" icon={Hourglass} subtitle="Counted per run, not captured as artifacts by the backend">
      {runs.length ? (
        <ul className="space-y-1.5 text-[12.5px]">
          {runs.map((r) => (
            <li key={r.id} className="flex items-center justify-between"><Link className="mono text-cyan-300 hover:text-cyan-200" to={`/monitor/${r.id}`}>{shortId(r.id)}</Link><Badge tone="amber">{r.summary.hangs} hang(s)</Badge></li>
          ))}
          <li className="pt-1 text-[11.5px] text-ink-400">Open a run to see its TIMEOUT test cases and harness errors.</li>
        </ul>
      ) : <p className="text-[12.5px] text-ink-300">No hangs recorded in dashboard runs.</p>}
    </Panel>
  );
}
