import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Config, Health } from "../api/types";
import { useAsync } from "./hooks";

interface AppCtx {
  health: Health | undefined;
  healthError: Error | undefined;
  config: Config | undefined;
  /** server clock minus browser clock, in seconds (API may run in WSL2 with its own clock) */
  clockSkew: number;
  refreshHealth: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  // Poll faster while a run is active so status changes propagate across pages.
  const h = useAsync(api.health, [], 3000);
  const c = useAsync(api.config, []);
  const [clockSkew, setClockSkew] = useState(0);
  useEffect(() => {
    if (h.data) setClockSkew(h.data.time - Date.now() / 1000);
  }, [h.data]);
  return (
    <Ctx.Provider value={{ health: h.data, healthError: h.error, config: c.data, clockSkew, refreshHealth: h.reload }}>
      {children}
    </Ctx.Provider>
  );
}

 
export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
