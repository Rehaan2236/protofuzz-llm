// Shared Recharts styling so every chart reads as one system.

export const CHART = {
  c: {
    emerald: "#34d399",
    cyan: "#22d3ee",
    amber: "#fbbf24",
    red: "#f87171",
    violet: "#a78bfa",
    slate: "#8792a0",
    grammar: "#34d399", // grammar-guided series
    baseline: "#fbbf24", // random baseline series
  },
  grid: { stroke: "#1e252d", strokeDasharray: "3 3", vertical: false },
  axis: { stroke: "#3a4450", tick: { fill: "#8792a0", fontSize: 11 }, tickLine: false, axisLine: { stroke: "#2a323c" } },
  legend: { wrapperStyle: { fontSize: 12, color: "#b4bdc8", paddingTop: 4 }, iconType: "plainline" as const },
};

interface TP {
  active?: boolean;
  label?: string | number;
  payload?: { name?: string; value?: number | string; color?: string; dataKey?: string }[];
  labelPrefix?: string;
  unit?: string;
}

export function TooltipBox({ active, payload, label, labelPrefix = "", unit = "" }: TP) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-ink-600 bg-ink-900/95 px-3 py-2 text-[12px] shadow-panel">
      <div className="mono mb-1 text-ink-300">{labelPrefix}{label}</div>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-ink-200">{p.name}</span>
          <span className="mono ml-auto pl-4 text-ink-100">{typeof p.value === "number" ? +p.value.toFixed(3) : p.value}{unit}</span>
        </div>
      ))}
    </div>
  );
}
