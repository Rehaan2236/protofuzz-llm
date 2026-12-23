import { AlertTriangle, Info, Loader2, RefreshCw, WifiOff, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Tone } from "../lib/format";

const TONE: Record<Tone, { chip: string; dot: string; text: string; ring: string; bg: string }> = {
  emerald: { chip: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300", dot: "bg-emerald-400", text: "text-emerald-300", ring: "border-emerald-500/40", bg: "bg-emerald-500/10" },
  amber: { chip: "border-amber-500/30 bg-amber-500/10 text-amber-300", dot: "bg-amber-400", text: "text-amber-300", ring: "border-amber-500/40", bg: "bg-amber-500/10" },
  red: { chip: "border-red-500/30 bg-red-500/10 text-red-300", dot: "bg-red-400", text: "text-red-300", ring: "border-red-500/40", bg: "bg-red-500/10" },
  cyan: { chip: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300", dot: "bg-cyan-400", text: "text-cyan-300", ring: "border-cyan-500/40", bg: "bg-cyan-500/10" },
  violet: { chip: "border-violet-400/30 bg-violet-400/10 text-violet-300", dot: "bg-violet-400", text: "text-violet-300", ring: "border-violet-400/40", bg: "bg-violet-400/10" },
  slate: { chip: "border-ink-500 bg-ink-800 text-ink-200", dot: "bg-ink-400", text: "text-ink-200", ring: "border-ink-500", bg: "bg-ink-800" },
};
export const toneClass = (t: Tone) => TONE[t];

export function Badge({ tone = "slate", children, pulse, title, mono }: { tone?: Tone; children: ReactNode; pulse?: boolean; title?: string; mono?: boolean }) {
  return (
    <span className={`chip ${TONE[tone].chip} ${mono ? "font-mono" : ""}`} title={title}>
      {pulse !== undefined && <span className={`h-1.5 w-1.5 rounded-full ${TONE[tone].dot} ${pulse ? "animate-pulseDot" : ""}`} />}
      {children}
    </span>
  );
}

export function Panel({ title, icon: Icon, actions, children, className = "", bodyClass = "p-4", subtitle }: {
  title?: ReactNode; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; subtitle?: ReactNode;
}) {
  return (
    <section className={`panel animate-fadeIn ${className}`}>
      {title && (
        <header className="panel-head">
          <div className="flex min-w-0 items-center gap-2">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-ink-300" />}
            <div className="min-w-0">
              <h2 className="panel-title truncate">{title}</h2>
              {subtitle && <p className="truncate text-[11.5px] text-ink-300">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone, icon: Icon, sub }: {
  label: string; value: ReactNode; hint?: string; tone?: Tone; icon?: LucideIcon; sub?: ReactNode;
}) {
  return (
    <div className="panel p-4" title={hint}>
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {Icon && <Icon className={`h-4 w-4 ${tone ? TONE[tone].text : "text-ink-400"}`} />}
      </div>
      <div className={`mt-2 font-mono text-2xl font-medium tabular-nums ${tone ? TONE[tone].text : "text-ink-100"}`}>{value}</div>
      {sub && <div className="mt-1 text-[12px] text-ink-300">{sub}</div>}
    </div>
  );
}

export function PageHeader({ title, kicker, description, actions }: { title: string; kicker?: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {kicker && <div className="label mb-1 text-cyan-400/80">{kicker}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-ink-100">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-300">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Loader2 className={`${className} animate-spin text-cyan-400`} aria-label="loading" />;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 px-1 py-6 text-[13px] text-ink-300">
      <Spinner /> {label}
    </div>
  );
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-ink-800 ${className}`} />;
}

export function EmptyState({ icon: Icon = Info, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid-bg flex flex-col items-center justify-center rounded-md border border-dashed border-ink-600 px-6 py-10 text-center">
      <div className="mb-3 rounded-full border border-ink-600 bg-ink-850 p-3">
        <Icon className="h-5 w-5 text-ink-300" />
      </div>
      <h3 className="text-[14px] font-medium text-ink-100">{title}</h3>
      {children && <div className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-ink-300">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: Error | undefined; onRetry?: () => void }) {
  if (!error) return null;
  const offline = (error as { code?: string }).code === "network";
  const Icon = offline ? WifiOff : AlertTriangle;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md border border-red-500/30 bg-red-500/[0.07] px-3 py-2.5 text-[13px] text-red-200">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
      <div className="min-w-0 flex-1 break-words">{error.message}</div>
      {onRetry && (
        <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      )}
    </div>
  );
}

export function Notice({ tone = "cyan", icon: Icon = Info, children, title }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; title?: string }) {
  return (
    <div className={`flex items-start gap-3 rounded-md border px-3 py-2.5 text-[12.5px] leading-relaxed ${TONE[tone].ring} ${TONE[tone].bg}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE[tone].text}`} />
      <div className="min-w-0 text-ink-200">
        {title && <div className={`mb-0.5 font-medium ${TONE[tone].text}`}>{title}</div>}
        {children}
      </div>
    </div>
  );
}

/** A metric the backend does not collect. Says why and what would be needed. */
export function Unavailable({ label, reason, needs }: { label: string; reason: string; needs?: string }) {
  return (
    <div className="rounded-md border border-dashed border-ink-600 bg-ink-850/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-ink-200">{label}</span>
        <Badge tone="slate">not collected</Badge>
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-300">{reason}</p>
      {needs && (
        <p className="mt-1 text-[12px] leading-relaxed text-ink-400">
          <span className="text-ink-300">Instrumentation needed:</span> {needs}
        </p>
      )}
    </div>
  );
}

export function Code({ children, className = "", maxH = "max-h-96" }: { children: ReactNode; className?: string; maxH?: string }) {
  return (
    <pre className={`mono overflow-auto whitespace-pre-wrap break-all rounded-md border border-ink-700 bg-ink-950 p-3 leading-relaxed text-ink-200 ${maxH} ${className}`}>
      {children}
    </pre>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="inline-flex rounded-md border border-ink-700 bg-ink-850 p-0.5">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`rounded px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
            value === t.id ? "bg-ink-700 text-ink-100" : "text-ink-300 hover:text-ink-100"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors ${
          checked ? "border-cyan-500/60 bg-cyan-500/30" : "border-ink-600 bg-ink-800"
        }`}
      >
        <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${checked ? "left-[18px] bg-cyan-300" : "left-0.5 bg-ink-400"}`} />
      </button>
      <span>
        <span className="block text-[13px] text-ink-100">{label}</span>
        {hint && <span className="block text-[12px] leading-relaxed text-ink-300">{hint}</span>}
      </span>
    </label>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-ink-300">{k}</dt>
          <dd className="min-w-0 break-words text-ink-100">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Collapsible({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-md border border-ink-700">
      <button className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] text-ink-200 hover:bg-ink-850" onClick={() => setOpen(!open)} aria-expanded={open}>
        {title}
        <span className="text-ink-400">{open ? "−" : "+"}</span>
      </button>
      {open && <div className="border-t border-ink-700 p-3">{children}</div>}
    </div>
  );
}
