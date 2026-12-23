import { ChevronRight } from "lucide-react";
import { useState } from "react";

/** Collapsible, syntax-coloured JSON tree. Long strings are truncated for display only. */
export function JsonView({ value, depth = 0, name, openDepth = 2, highlight }: {
  value: unknown; depth?: number; name?: string; openDepth?: number; highlight?: string;
}) {
  const [open, setOpen] = useState(depth < openDepth);
  const key = name !== undefined && (
    <span className={highlight && name.toLowerCase().includes(highlight.toLowerCase()) ? "rounded bg-amber-400/20 text-amber-200" : "text-cyan-300"}>
      "{name}"<span className="text-ink-400">: </span>
    </span>
  );

  if (value === null || typeof value !== "object") {
    let cls = "text-ink-200";
    let shown = String(value);
    if (typeof value === "string") {
      cls = "text-emerald-300";
      const esc = JSON.stringify(value);
      shown = esc.length > 160 ? `${esc.slice(0, 160)}…" (${value.length} chars)` : esc;
    } else if (typeof value === "number") cls = "text-amber-300";
    else if (typeof value === "boolean") cls = "text-violet-300";
    else if (value === null) cls = "text-ink-400";
    return (
      <div className="mono pl-4 leading-6">
        {key}<span className={cls}>{shown}</span>
      </div>
    );
  }

  const isArr = Array.isArray(value);
  const entries = isArr ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as object);
  const [o, c] = isArr ? ["[", "]"] : ["{", "}"];
  return (
    <div className={depth ? "pl-4" : ""}>
      <button className="mono flex items-center leading-6 text-ink-200 hover:text-ink-100" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight className={`-ml-4 h-3.5 w-3.5 text-ink-400 transition-transform ${open ? "rotate-90" : ""}`} />
        {key}
        <span className="text-ink-400">{o}</span>
        {!open && <span className="px-1 text-ink-400">{entries.length} {isArr ? "items" : "keys"}</span>}
        {!open && <span className="text-ink-400">{c}</span>}
      </button>
      {open && (
        <>
          {entries.map(([k, v]) => (
            <JsonView key={k} name={isArr ? undefined : k} value={v} depth={depth + 1} openDepth={openDepth} highlight={highlight} />
          ))}
          <div className="mono pl-0 leading-6 text-ink-400">{c}</div>
        </>
      )}
    </div>
  );
}
