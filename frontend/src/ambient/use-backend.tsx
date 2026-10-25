import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { fetchDetectorStatus, liveApi, startBackendServices } from "./api";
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
  const probeInFlight = useRef(false);
  const startInFlight = useRef<Promise<void> | null>(null);
  const [state, setState] = useState<BackendState>({
    source: "sim",
    connected: false,
    probing: true,
    health: null,
    failures: 1,
    detectorStatus: null,
  });

  const probe = useCallback(async () => {
    if (probeInFlight.current) return;
    probeInFlight.current = true;
    setState((s) => ({ ...s, probing: true }));
    try {
      const [health, detectorStatus] = await Promise.all([
        liveApi.health(),
        fetchDetectorStatus().catch(() => ({ is_active: false, fps: 0, objects: 0, labels: [] })),
      ]);
      setState((s) => ({ ...s, source: "live", connected: true, probing: false, health, failures: 0, detectorStatus }));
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
    } finally { probeInFlight.current = false; }
  }, []);

  // Dev convenience: ask the Vite dev server to launch the Python stack,
  // then let the normal probe loop pick up the health endpoint.
  const startBackend = useCallback(() => {
    if (startInFlight.current) return startInFlight.current;
    startInFlight.current = (async () => {
      const result = await startBackendServices();
      await probe();
      if (result.failed.length) throw new Error(`${result.failed.join(", ")}. ${result.note ?? ""}`);
    })().finally(() => { startInFlight.current = null; });
    return startInFlight.current;
  }, [probe]);

  useEffect(() => {
    void probe();
  }, [probe]);

  // Detect both service recovery and failure without overlapping slow probes.
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) void probe(); }, 8000);
    return () => window.clearInterval(id);
  }, [probe]);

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
