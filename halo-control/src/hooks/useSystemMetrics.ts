import { useEffect, useRef, useState } from "react";
import { fetchSystemSnapshot } from "../services/systemMetrics";
import type { SystemSnapshot } from "../types/metrics";

const REFRESH_INTERVAL_MS = 5000;

export type UseSystemMetricsResult = {
  snapshot: SystemSnapshot | null;
  loading: boolean;
  error: string | null;
};

export function useSystemMetrics(): UseSystemMetricsResult {
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const next = await fetchSystemSnapshot();
        if (!cancelled) {
          setSnapshot(next);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Telemetry failed");
          setLoading(false);
        }
      }
    };

    void load();

    intervalRef.current = window.setInterval(() => {
      void load();
    }, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
      }
    };
  }, []);

  return { snapshot, loading, error };
}
