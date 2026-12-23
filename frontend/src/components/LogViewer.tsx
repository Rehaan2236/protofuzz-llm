import { Download, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { Badge } from "./ui";

/** Tails results/runs/<id>/run.log (merged stdout+stderr of the CLI process). */
export function LogViewer({ runId, live, height = "h-80" }: { runId: string; live: boolean; height?: string }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string>();
  const [follow, setFollow] = useState(true);
  const offset = useRef(0);
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    offset.current = 0;
    setText("");
    let stop = false;
    let timer: number | undefined;
    const tick = async () => {
      try {
        // drain everything currently available
        for (let i = 0; i < 20; i++) {
          const r = await api.runLog(runId, offset.current);
          if (stop) return;
          if (r.text) setText((t) => (t + r.text).slice(-400_000));
          const more = r.offset < r.size;
          offset.current = r.offset;
          if (!more) break;
        }
        setErr(undefined);
      } catch (e) {
        setErr((e as Error).message);
      }
      if (!stop && live) timer = window.setTimeout(tick, 1000);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [runId, live]);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text, follow]);

  const lines = text.split("\n");
  return (
    <div className="overflow-hidden rounded-md border border-ink-700 bg-ink-950">
      <div className="flex items-center justify-between gap-2 border-b border-ink-800 px-3 py-1.5">
        <div className="flex items-center gap-2 text-[11.5px] text-ink-300">
          <span className="mono">run.log</span>
          {live ? <Badge tone="cyan" pulse>streaming process output</Badge> : <Badge tone="slate">historical log</Badge>}
        </div>
        <div className="flex items-center gap-1">
          {live && (
            <button className="btn-ghost !px-2 !py-0.5 text-[11.5px]" onClick={() => setFollow(!follow)} aria-pressed={follow}>
              {follow ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />} {follow ? "Following" : "Paused"}
            </button>
          )}
          <a className="btn-ghost !px-2 !py-0.5 text-[11.5px]" href={`/api/artifacts?path=${encodeURIComponent(`results/runs/${runId}/run.log`)}&download=true`}>
            <Download className="h-3 w-3" /> Download
          </a>
        </div>
      </div>
      <pre ref={box} className={`mono overflow-auto px-3 py-2 text-[12px] leading-[1.6] ${height}`}>
        {err && <div className="text-red-300">log unavailable: {err}</div>}
        {!text && !err && <span className="text-ink-400">{live ? "Waiting for process output…" : "Log is empty."}</span>}
        {text &&
          lines.map((l, i) => (
            <div key={i} className={lineClass(l)}>{l.length > 400 ? `${l.slice(0, 400)}… [+${l.length - 400} chars]` : l || " "}</div>
          ))}
      </pre>
    </div>
  );
}

function lineClass(l: string): string {
  if (/^ERROR|\[FAIL\]|Traceback|Error:/.test(l)) return "text-red-300";
  if (/WARN|WARNING/.test(l)) return "text-amber-300";
  if (/\[OK\]|\[DONE\]/.test(l)) return "text-emerald-300";
  if (/LOCAL FIXTURES/.test(l)) return "text-violet-300";
  if (/^INFO/.test(l)) return "text-ink-300";
  if (/^\[\d\]/.test(l)) return "text-cyan-300";
  return "text-ink-200";
}
