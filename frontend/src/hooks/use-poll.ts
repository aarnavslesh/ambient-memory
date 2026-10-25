import { useEffect, useRef, useState } from "react";

export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    if (intervalMs <= 0) return;
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}

export function usePoll<T>(
  fn: () => Promise<T>,
  intervalMs = 3000,
  refreshKey = "",
): { data: T | null; loading: boolean; error: Error | null } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // The caller typically passes an inline lambda, which is a NEW function
  // every render. Keeping the effect dependent on `fn` would tear down and
  // restart the interval (and refetch immediately) on every state update —
  // a request storm that starved SQLite and made the detector's writes hit
  // "database is locked". So: interval lifetime depends only on intervalMs,
  // and the fn is read through a ref refreshed each render.
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let mounted = true;
    setData(null);
    setLoading(true);
    setError(null);
    let timer: ReturnType<typeof setInterval> | null = null;
    let inFlight = false;

    const run = async () => {
      if (inFlight) return; // never overlap: a slow response must not pile up
      inFlight = true;
      try {
        const result = await fnRef.current();
        if (mounted) { setData(result); setError(null); }
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err : new Error(String(err)));
      }      finally {
        inFlight = false;
        if (mounted) {
          // Only the initial run flips the spinner on; later refreshes keep
          // the previous data visible instead of blinking.
          setLoading(false);
        }
      }
    };

    const start = () => {
      run();
      timer = setInterval(run, intervalMs);
    };
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    start();
    const onVis = () => {
      if (document.hidden) {
        stop();
      } else {
        start();
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      mounted = false;
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [intervalMs, refreshKey]);

  return { data, loading, error };
}
