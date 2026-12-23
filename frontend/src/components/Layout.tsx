import {
  Activity, BarChart3, Bug, Dna, FileText, Gauge, Menu, Network, Play, ScrollText, Server, ShieldCheck, Sparkles, X, type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useApp } from "../lib/AppContext";
import { MODE_LABEL } from "../lib/format";
import { Badge } from "./ui";

const NAV: { section: string; items: { to: string; label: string; icon: LucideIcon }[] }[] = [
  {
    section: "Operations",
    items: [
      { to: "/", label: "Overview", icon: Gauge },
      { to: "/control", label: "Control Center", icon: Play },
      { to: "/monitor", label: "Execution Monitor", icon: Activity },
    ],
  },
  {
    section: "Fuzzer Internals",
    items: [
      { to: "/pipeline", label: "Architecture", icon: Network },
      { to: "/grammar", label: "Grammar Explorer", icon: ScrollText },
      { to: "/mutations", label: "Seeds & Mutations", icon: Dna },
    ],
  },
  {
    section: "Research",
    items: [
      { to: "/evaluation", label: "Evaluation", icon: BarChart3 },
      { to: "/triage", label: "Crash Triage", icon: Bug },
      { to: "/reports", label: "Results & Reports", icon: FileText },
    ],
  },
];

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-4 py-4">
      <div className="flex h-8 w-8 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/10">
        <ShieldCheck className="h-4 w-4 text-emerald-400" />
      </div>
      <div className="leading-tight">
        <div className="text-[13.5px] font-semibold tracking-wide text-ink-100">PROTOFUZZ<span className="text-emerald-400">-LLM</span></div>
        <div className="text-[10.5px] uppercase tracking-[0.14em] text-ink-400">FTP fuzzing console</div>
      </div>
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { health } = useApp();
  const active = health?.active_run;
  return (
    <nav className="flex h-full flex-col" aria-label="Main">
      <Brand />
      <div className="flex-1 space-y-5 overflow-y-auto px-2 pb-4 pt-2">
        {NAV.map((g) => (
          <div key={g.section}>
            <div className="label px-2 pb-1.5 text-[10px] text-ink-400">{g.section}</div>
            <ul className="space-y-0.5">
              {g.items.map((it) => (
                <li key={it.to}>
                  <NavLink
                    to={it.to}
                    end={it.to === "/"}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors ${
                        isActive ? "bg-ink-800 text-ink-100 shadow-[inset_2px_0_0_0_#34d399]" : "text-ink-300 hover:bg-ink-850 hover:text-ink-100"
                      }`
                    }
                  >
                    <it.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1">{it.label}</span>
                    {it.to === "/monitor" && active && <span className="h-1.5 w-1.5 animate-pulseDot rounded-full bg-cyan-400" />}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-ink-800 px-4 py-3 text-[11px] leading-relaxed text-ink-400">
        <div className="flex items-center gap-1.5 text-ink-300"><Server className="h-3 w-3" /> SUT locked to</div>
        <div className="mono text-[11.5px] text-ink-200">127.0.0.1:2121 · vsftpd</div>
        <div className="mt-1">Loopback only · not configurable</div>
      </div>
    </nav>
  );
}

function StatusPill({ ok, label, title, warn }: { ok: boolean | undefined; label: string; title: string; warn?: boolean }) {
  const tone = ok === undefined ? "slate" : ok ? "emerald" : warn ? "amber" : "red";
  return <Badge tone={tone} pulse={false} title={title}>{label}</Badge>;
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { health, healthError } = useApp();
  const active = health?.active_run;
  const apiOk = healthError ? false : health ? true : undefined;
  const mode = active ? (active.mode === "demo" ? "Offline Demo" : active.mode === "protofuzz" ? "Live Fuzzing" : "Random Baseline") : "Idle";
  const modeTone = active ? (active.mode === "demo" ? "violet" : active.mode === "protofuzz" ? "cyan" : "amber") : "slate";
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-ink-800 bg-ink-950/85 px-4 backdrop-blur">
      <button className="text-ink-300 hover:text-ink-100 lg:hidden" onClick={onMenu} aria-label="Open navigation">
        <Menu className="h-5 w-5" />
      </button>
      <div className="flex min-w-0 items-center gap-2">
        <span className="label hidden sm:inline">Mode</span>
        <Link to={active ? "/monitor" : "/control"}>
          <Badge tone={modeTone} pulse={!!active} title={active ? `${MODE_LABEL[active.mode]} · ${active.id}` : "No experiment running"}>{mode}</Badge>
        </Link>
      </div>
      <div className="ml-auto flex items-center gap-1.5 overflow-x-auto">
        <StatusPill ok={apiOk} label={apiOk === false ? "API offline" : "API"} title={healthError ? healthError.message : `FastAPI adapter · Python ${health?.python ?? "?"}`} />
        <StatusPill ok={health?.sut.reachable} warn label={health ? (health.sut.reachable ? "vsftpd up" : "vsftpd down") : "vsftpd"} title="TCP probe of 127.0.0.1:2121 every 3 s" />
        <span className="hidden sm:inline">
          <StatusPill ok={health ? health.llm.api_key_configured && health.llm.sdk_installed : undefined} warn
            label={health ? (health.llm.api_key_configured && health.llm.sdk_installed ? "Claude ready" : "Claude off") : "Claude"}
            title={health ? `anthropic SDK ${health.llm.sdk_installed ? "installed" : "missing"} · API key ${health.llm.api_key_configured ? "configured" : "not set"} (value never exposed)` : ""} />
        </span>
      </div>
    </header>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 border-r border-ink-800 bg-ink-900/60 lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-ink-700 bg-ink-900">
            <button className="absolute right-3 top-4 text-ink-300" onClick={() => setOpen(false)} aria-label="Close navigation"><X className="h-4 w-4" /></button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setOpen(true)} />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-6 lg:px-8">
            <Outlet />
          </div>
          <footer className="mx-auto flex max-w-[1400px] items-center gap-2 px-4 pb-6 text-[11px] text-ink-500 md:px-6 lg:px-8">
            <Sparkles className="h-3 w-3" /> All figures shown come from files written by the backend. Nothing is simulated.
          </footer>
        </main>
      </div>
    </div>
  );
}
