import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// ------------------------------------------------------------------ toasts
type ToastKind = "success" | "error" | "info" | "warn";
interface Toast { id: number; kind: ToastKind; title: string; body?: string }
const ToastCtx = createContext<(kind: ToastKind, title: string, body?: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const push = useCallback((kind: ToastKind, title: string, body?: string) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, kind, title, body }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 8000 : 4500);
  }, []);
  const icons = { success: CheckCircle2, error: XCircle, info: Info, warn: AlertTriangle };
  const colors = { success: "text-emerald-400", error: "text-red-400", info: "text-cyan-400", warn: "text-amber-400" };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const Icon = icons[t.kind];
          return (
            <div key={t.id} className="panel pointer-events-auto flex animate-fadeIn items-start gap-3 p-3">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${colors[t.kind]}`} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink-100">{t.title}</div>
                {t.body && <div className="mt-0.5 break-words text-[12px] text-ink-300">{t.body}</div>}
              </div>
              <button aria-label="Dismiss" className="text-ink-400 hover:text-ink-100" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

 
export const useToast = () => useContext(ToastCtx);

// ------------------------------------------------------------------ dialog
export function ConfirmDialog({ open, title, children, confirmLabel, tone = "cyan", onConfirm, onCancel, busy }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; tone?: "cyan" | "amber" | "danger";
  onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [open, onCancel]);
  if (!open) return null;
  const btn = tone === "amber" ? "btn-amber" : tone === "danger" ? "btn-danger" : "btn-cyan";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]" onMouseDown={onCancel}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="dlg-title" className="panel w-full max-w-lg animate-fadeIn" onMouseDown={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h2 id="dlg-title" className="panel-title">{title}</h2>
          <button aria-label="Close" className="text-ink-400 hover:text-ink-100" onClick={onCancel}><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 p-4 text-[13px] leading-relaxed text-ink-200">{children}</div>
        <div className="flex justify-end gap-2 border-t border-ink-700 px-4 py-3">
          <button className="btn-ghost" onClick={onCancel} data-autofocus>Cancel</button>
          <button className={btn} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
