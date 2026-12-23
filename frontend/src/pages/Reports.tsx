import { Download, FileBarChart, FileJson, FileSpreadsheet, FileText, History, Image, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, artifactUrl } from "../api/client";
import type { Mode, RunStatus as RS } from "../api/types";
import { useToast } from "../components/feedback";
import { JsonView } from "../components/JsonView";
import { RunTable } from "../components/runs";
import { Badge, Code, EmptyState, ErrorBanner, Loading, Notice, PageHeader, Panel } from "../components/ui";
import { fmtBytes, fmtDuration, fmtTime } from "../lib/format";
import { useAsync } from "../lib/hooks";

function parseCsv(text: string): string[][] {
  return text.trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(","));
}

function CsvPreview({ path, mtime }: { path: string; mtime: string }) {
  const csv = useAsync(async () => {
    const r = await fetch(artifactUrl(path));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseCsv(await r.text());
  }, [path, mtime]);
  if (csv.error) return <ErrorBanner error={csv.error} />;
  if (!csv.data) return <Loading />;
  const [head, ...rows] = csv.data;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead><tr>{head?.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="mono text-[12px]">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function JsonInspector({ path, mtime }: { path: string; mtime: string }) {
  const j = useAsync(async () => {
    const r = await fetch(artifactUrl(path));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<unknown>;
  }, [path, mtime]);
  if (j.error) return <ErrorBanner error={j.error} />;
  if (j.data === undefined) return <Loading />;
  return <div className="max-h-[560px] overflow-auto rounded-md border border-ink-700 bg-ink-950 p-3 pl-6"><JsonView value={j.data} openDepth={1} /></div>;
}

export default function Reports() {
  const toast = useToast();
  const res = useAsync(api.results, [], 6000);
  const crashes = useAsync(api.crashes, []);
  const [mode, setMode] = useState<"all" | Mode>("all");
  const [status, setStatus] = useState<"all" | RS>("all");
  const [q, setQ] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportOut, setExportOut] = useState<string>();
  const [inspect, setInspect] = useState<string>("");

  const runs = useMemo(() => (res.data?.runs ?? []).filter((r) =>
    (mode === "all" || r.mode === mode) && (status === "all" || r.status === status) && (!q || r.id.includes(q) || (r.error ?? "").toLowerCase().includes(q.toLowerCase()))), [res.data, mode, status, q]);

  const exportNow = async () => {
    setExporting(true);
    try {
      const r = await api.exportResults();
      setExportOut(`$ ${r.command}\n${r.output}`);
      toast(r.exit_code === 0 ? "success" : "error", r.exit_code === 0 ? "Export finished" : "Export failed", `${r.files.length} file(s) in results/`);
      await res.reload();
    } catch (e) {
      toast("error", "Export failed", (e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const files = res.data?.exports ?? [];
  const csv = files.find((f) => f.name === "results.csv");
  const pngs = files.filter((f) => f.name.endsWith(".png"));
  const jsons = files.filter((f) => f.name.endsWith(".json"));
  const runJsons = (res.data?.runs ?? []).filter((r) => r.has_results).map((r) => ({ path: `results/runs/${r.id}/results.json`, label: `runs/${r.id}/results.json`, mtime: r.finished_at ?? "" }));
  const inspectables = [...jsons.map((f) => ({ path: f.path, label: f.path, mtime: f.modified_at })), ...runJsons];
  const current = inspectables.find((x) => x.path === inspect) ?? inspectables[0];

  return (
    <>
      <PageHeader kicker="Research" title="Results & Reports"
        description="Run history, the CLI's results files, exports (python -m src.main --results) and crash reports. Missing files are shown as missing and never regenerated with placeholder values."
        actions={<button className="btn-cyan" onClick={exportNow} disabled={exporting}><RefreshCw className={`h-4 w-4 ${exporting ? "animate-spin" : ""}`} /> {exporting ? "Exporting…" : "Export results (--results)"}</button>} />

      <div className="space-y-5">
        <ErrorBanner error={res.error} onRetry={res.reload} />
        {exportOut && <Panel title="Export output" icon={FileBarChart}><Code maxH="max-h-48">{exportOut}</Code></Panel>}

        <Panel title="Run history" icon={History} bodyClass="p-0"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative"><Search className="absolute left-2 top-1.5 h-3.5 w-3.5 text-ink-400" /><input className="input !w-44 !py-1 pl-7 text-[12px]" placeholder="Search id / error" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search runs" /></div>
              <select className="input !w-auto !py-1 text-[12px]" value={mode} onChange={(e) => setMode(e.target.value as "all" | Mode)} aria-label="Filter mode">
                <option value="all">All modes</option><option value="demo">Offline demo</option><option value="protofuzz">Grammar-guided</option><option value="baseline">Baseline</option>
              </select>
              <select className="input !w-auto !py-1 text-[12px]" value={status} onChange={(e) => setStatus(e.target.value as "all" | RS)} aria-label="Filter status">
                <option value="all">All statuses</option>{["completed", "failed", "running", "cancelled", "timeout", "interrupted"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          }>
          <div className="p-3">{res.data ? <RunTable runs={runs} empty={(res.data.runs.length ? <p className="p-4 text-[12.5px] text-ink-300">No runs match the filters.</p> : undefined)} /> : <Loading />}</div>
        </Panel>

        <div className="grid gap-5 xl:grid-cols-2">
          <Panel title="CLI results files" icon={FileJson} subtitle="results/results_<mode>.json: latest run per mode, overwritten by every run">
            {res.data?.cli_results.length ? (
              <div className="overflow-x-auto"><table className="table">
                <thead><tr><th>File</th><th>Tests</th><th>Codes</th><th>States</th><th>Hangs</th><th>Crash c.</th><th>Duration</th></tr></thead>
                <tbody>
                  {res.data.cli_results.map((c) => (
                    <tr key={c.path}>
                      <td className="mono text-[12px]"><a className="text-cyan-300 hover:text-cyan-200" href={artifactUrl(c.path, true)}>{c.path}</a><div className="text-[11px] text-ink-400">{fmtTime(c.modified_at)}</div></td>
                      {c.summary ? <>
                        <td className="mono">{c.summary.tests_executed}</td><td className="mono">{c.summary.unique_response_codes}</td><td className="mono">{c.summary.unique_states}</td>
                        <td className="mono">{c.summary.hangs}</td><td className="mono">{c.summary.crashes_candidate}</td><td className="mono">{fmtDuration(c.summary.duration_s)}</td>
                      </> : <td colSpan={6} className="text-red-300">{c.error}</td>}
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : (
              <EmptyState icon={FileJson} title="NOT YET RUN">No <span className="mono">results_*.json</span> yet. They are written only by completed <span className="mono">--run</span> / <span className="mono">--baseline</span> experiments.</EmptyState>
            )}
          </Panel>

          <Panel title="Export artifacts" icon={Download} subtitle="results.json · results.csv · response_diversity.png · state_reach.png">
            {files.length ? (
              <ul className="space-y-1.5">
                {files.map((f) => (
                  <li key={f.path} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-ink-700 bg-ink-850/60 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2">
                      {f.name.endsWith(".png") ? <Image className="h-4 w-4 text-violet-300" /> : f.name.endsWith(".csv") ? <FileSpreadsheet className="h-4 w-4 text-emerald-300" /> : <FileJson className="h-4 w-4 text-cyan-300" />}
                      <span className="mono truncate text-[12.5px] text-ink-100">{f.path}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3 text-[11.5px] text-ink-400">{fmtBytes(f.size)} · {fmtTime(f.modified_at)}
                      <a className="btn-ghost !px-2 !py-0.5 text-[11.5px]" href={artifactUrl(f.path, true)}><Download className="h-3 w-3" /> Download</a></span>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={Download} title="No export files">Click <b>Export results</b>. With no live runs, the CLI reports "NOT YET RUN" and writes nothing.</EmptyState>}
          </Panel>
        </div>

        {csv && <Panel title="results.csv" icon={FileSpreadsheet} actions={<a className="btn-ghost !py-1 text-[12px]" href={artifactUrl(csv.path, true)}><Download className="h-3.5 w-3.5" /> CSV</a>}><CsvPreview path={csv.path} mtime={csv.modified_at} /></Panel>}

        {pngs.length > 0 && (
          <Panel title="Generated graphs (matplotlib)" icon={Image} subtitle="Produced by src/results.py export_graphs()">
            <div className="grid gap-4 md:grid-cols-2">
              {pngs.map((p) => (
                <figure key={p.path} className="rounded-md border border-ink-700 bg-white p-2">
                  <img src={`${artifactUrl(p.path)}&v=${encodeURIComponent(p.modified_at)}`} alt={p.name} className="mx-auto" />
                  <figcaption className="mono mt-1 text-center text-[11px] text-ink-600">{p.name}</figcaption>
                </figure>
              ))}
            </div>
          </Panel>
        )}

        <Panel title="JSON inspection" icon={FileJson}
          actions={inspectables.length > 0 && (
            <select className="input mono !w-auto max-w-full !py-1 text-[12px] sm:max-w-[360px]" value={current?.path} onChange={(e) => setInspect(e.target.value)} aria-label="Select JSON file">
              {inspectables.map((x) => <option key={x.path} value={x.path}>{x.label}</option>)}
            </select>
          )}>
          {current ? <JsonInspector path={current.path} mtime={current.mtime} /> : <EmptyState icon={FileJson} title="No JSON results to inspect">Archived run results and CLI results appear here after the first completed live run.</EmptyState>}
        </Panel>

        <Panel title="Crash reports" icon={FileText} subtitle="reports/crash_NNN.md, written by src/triage/reporter.py">
          {crashes.data?.crashes.filter((c) => c.report).length ? (
            <ul className="space-y-1">
              {crashes.data.crashes.filter((c) => c.report).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3">
                  <Link to={`/triage/${c.id}`} className="mono text-[12.5px] text-cyan-300 hover:text-cyan-200">{c.report}</Link>
                  <span className="flex items-center gap-2">
                    <Badge tone={c.metadata.reproduced ? "red" : c.metadata.reproduced === false ? "amber" : "slate"}>{c.metadata.reproduced == null ? "not replayed" : c.metadata.reproduced ? "reproduced" : "not reproduced"}</Badge>
                    <a className="btn-ghost !px-2 !py-0.5 text-[11.5px]" href={artifactUrl(c.report!, true)}><Download className="h-3 w-3" /> .md</a>
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[12.5px] text-ink-300">No crash reports. One is generated for each crash candidate captured during a live run.</p>}
        </Panel>

        <Notice title="Where files live">
          Dashboard runs: <span className="mono">results/runs/&lt;run_id&gt;/</span> (meta.json, run.log, progress.jsonl, results.json). CLI outputs: <span className="mono">results/</span>. Crashes: <span className="mono">crashes/</span>. Reports: <span className="mono">reports/</span>. All are git-ignored generated artifacts.
        </Notice>
      </div>
    </>
  );
}
