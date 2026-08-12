import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Runs an async loader and tracks its state. `deps` re-triggers the load.
 * Stale responses are discarded so fast filter changes can't race.
 */
export function useAsync(loader, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const runId = useRef(0);

  const run = useCallback(async () => {
    const current = ++runId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loader();
      if (current === runId.current) setData(result);
    } catch (err) {
      if (current === runId.current) setError(err);
    } finally {
      if (current === runId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { run(); }, [run]);

  return { data, error, loading, reload: run, setData };
}

/** Debounce any fast-changing value (search boxes, sliders). */
export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/** Re-render on an interval — used for live "clocked in for 6h 24m" counters. */
export function useTicker(intervalMs = 60_000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
}
