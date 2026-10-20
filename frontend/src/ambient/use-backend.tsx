import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { liveApi } from "./api";
import { simApi } from "./simulator";
import type { Backend, Health } from "./types";

export type Source = "live" | "sim";

interface BackendState {
  source: Source;
  connected: boolean;
  probing: boolean;
  health: Health | null;
}

interface BackendContextValue extends BackendState {
  backend: Backend;
  probe: () => Promise<void>;
}

const BackendContext = createContext<BackendContextValue | null>(null);

export function BackendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BackendState>({
    source: "sim",
    connected: false,
    probing: true,
    health: null,
  });

  const probe = useCallback(async () => {
    setState((s) => ({ ...s, probing: true }));
    try {
      const health = await liveApi.health();
      setState({ source: "live", connected: true, probing: false, health });
    } catch {
      setState({ source: "sim", connected: false, probing: false, health: null });
    }
  }, []);

  useEffect(() => {
    void probe();
  }, [probe]);

  // While disconnected, keep trying in the background so starting the
  // detector later "just works".
  useEffect(() => {
    if (state.connected) return;
    const id = window.setInterval(() => void probe(), 8000);
    return () => window.clearInterval(id);
  }, [state.connected, probe]);

  const backend = useMemo<Backend>(
    () => (state.source === "live" ? liveApi : simApi),
    [state.source],
  );

  const value = useMemo(
    () => ({ ...state, backend, probe }),
    [state, backend, probe],
  );

  return <BackendContext.Provider value={value}>{children}</BackendContext.Provider>;
}

export function useBackend(): BackendContextValue {
  const ctx = useContext(BackendContext);
  if (!ctx) throw new Error("useBackend must be used within <BackendProvider>");
  return ctx;
}
