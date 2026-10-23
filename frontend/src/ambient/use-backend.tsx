import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { liveApi, startBackendServices } from "./api";
import { simApi } from "./simulator";
import type { Backend, Health } from "./types";

export type Source = "live" | "sim";

interface BackendState {
  source: Source;
  connected: boolean;
  probing: boolean;
  health: Health | null;
  /** Consecutive failed health probes since the last success. */
  failures: number;
  /** Current detector heartbeat — actively scanning, fps, objects, labels. */
  detectorStatus: { is_active: boolean; fps: number; objects: number; labels: string[] } | null;
}

/** How many failed probes in a row we tolerate before swapping to the sim.
 *  One stall under DB pressure should never silently swap your real data. */
const FAILURES_BEFORE_SIM = 2;

interface BackendContextValue extends BackendState {
  backend: Backend;
  probe: () => Promise<void>;
  /** Dev-server helper: spawn the local detector stack, then re-probe. */
  startBackend: () => Promise<void>;
}

const BackendContext = createContext<BackendContextValue | null>(null);

export function BackendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BackendState>({
    source: "sim",
    connected: false,
    probing: true,
    health: null,
    failures: 1,
    detectorStatus: null,
  });

  const probe = useCallback(async () => {
    setState((s) => ({ ...s, probing: true }));
    try {
      const health = await liveApi.health();
      setState({ source: "live", connected: true, probing: false, health, failures: 0, detectorStatus: null });
    } catch {
      setState((s) => {
        const failures = s.failures + 1;
        const toSim = failures >= FAILURES_BEFORE_SIM;
        return {
          source: toSim ? ("sim" as const) : ("live" as const),
          connected: false,
          probing: false,
          health: null,
          failures,
          detectorStatus: null,
        };
      });
    }
  }, []);

  // Poll detector heartbeat every 8s while the tab is visible.
  useEffect(() => {
    if (state.source !== "live") return;
    const id = window.setInterval(async () => {
      try {
        const resp = await fetch("/detector-status", { credentials: "same-origin" });
        const data = await resp.json();
        setState((s) => ({ ...s, detectorStatus: data }));
      } catch {
        // ignore fetch errors — the status file may be stale
      }
    }, 8000);
    return () => window.clearInterval(id);
  }, [state.source]);

  // Dev convenience: ask the Vite dev server to launch the Python stack,
  // then let the normal probe loop pick up the health endpoint.
  const startBackend = useCallback(async () => {
    try {
      await startBackendServices();
    } catch (err) {
      console.error("start backend services failed", err);
    }
    await probe();
  }, [probe]);

  useEffect(() => {
    void probe();
  }, [probe]);

  // While disconnected, keep trying in the background so starting the
  // detector later "just works".
  useEffect(() => {
    if (state.connected) return;
    const id = window.setInterval(async () => {
      try {
        const resp = await fetch("/detector-status", { credentials: "same-origin" });
        const data = await resp.json();
        setState((s) => ({ ...s, detectorStatus: data }));
      } catch {
        // ignore fetch errors
      }
    }, 8000);
    return () => window.clearInterval(id);
  }, [state.connected, probe]);

  const backend = useMemo<Backend>(
    () => (state.source === "live" ? liveApi : simApi),
    [state.source],
  );

  const value = useMemo(
    () => ({ ...state, backend, probe, startBackend }),
    [state.source, state.connected, state.probing, state.health, state.failures, state.detectorStatus, backend, probe, startBackend],
  );

  return <BackendContext.Provider value={value}>{children}</BackendContext.Provider>;
}

export function useBackend(): BackendContextValue {
  const ctx = useContext(BackendContext);
  if (!ctx) throw new Error("useBackend must be used within <BackendProvider>");
  return ctx;
}
