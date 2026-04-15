import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBrowserFallbackSnapshot,
  fetchSystemSnapshot,
} from "../services/systemMetrics";
import { interpretMetric } from "../services/systemAnalysis";
import type { MetricTemporalState } from "../services/systemAnalysis";
import type {
  ProviderHealthState,
  ProviderLifecycleEvent,
  SystemMetric,
  SystemSnapshot,
  TelemetryCapability,
  UseSystemMetricsResult,
} from "../types/metrics";

const BASE_REFRESH_INTERVAL_MS = 5000;
const MAX_BACKOFF_FACTOR = 4;
const STALE_AFTER_MS = 15000;
const TREND_WINDOW = 12;
const PROVIDER_EVENT_WINDOW = 10;

function parseMetricValue(rawValue: string): number | null {
  const match = rawValue.match(/-?\d+(\.\d+)?/);
  if (!match) {
    return null;
  }

  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function enrichWithAnalysis(
  snapshot: SystemSnapshot,
  stateRegistry: Map<string, MetricTemporalState>,
): SystemSnapshot {
  const now = snapshot.collectedAt;
  const metrics: SystemMetric[] = snapshot.metrics.map((metric) => {
    const numeric = parseMetricValue(metric.value);
    if (numeric === null) return metric;

    const previousState = stateRegistry.get(metric.id) ?? null;
    const { state, text, severity } = interpretMetric(
      metric.id,
      numeric,
      previousState,
      now,
    );
    stateRegistry.set(metric.id, state);

    return {
      ...metric,
      interpretation: { text, severity, transition: state.transition, direction: state.direction },
      analysisState: state,
    };
  });

  return { ...snapshot, metrics };
}

function enrichWithTrend(
  snapshot: SystemSnapshot,
  trendHistory: Map<string, number[]>,
): SystemSnapshot {
  const metrics: SystemMetric[] = snapshot.metrics.map((metric) => {
    const numeric = parseMetricValue(metric.value);
    const points = trendHistory.get(metric.id) ?? [];
    const nextPoints =
      numeric === null ? points : [...points, numeric].slice(-TREND_WINDOW);
    trendHistory.set(metric.id, nextPoints);

    const trendDelta =
      nextPoints.length > 1
        ? Number((nextPoints[nextPoints.length - 1] - nextPoints[0]).toFixed(2))
        : null;

    return {
      ...metric,
      trendPoints: nextPoints,
      trendDelta,
    };
  });

  return {
    ...snapshot,
    metrics,
  };
}

function enrichCapabilities(
  snapshot: SystemSnapshot,
  capabilitySuccessHistory: Map<string, number>,
): SystemSnapshot {
  const capabilities: TelemetryCapability[] = snapshot.capabilities.map(
    (capability) => {
      const checkedAt = snapshot.collectedAt;
      // Browser-fallback snapshots use browser APIs which succeed independently of Tauri.
      // isStale/errorMessage reflect a Tauri channel failure, not a browser probe failure,
      // so treat supported browser-fallback capabilities as healthy.
      const isHealthySnapshot =
        snapshot.source === "browser-fallback"
          ? true
          : !snapshot.isStale && !snapshot.errorMessage;

      if (isHealthySnapshot && capability.supported) {
        capabilitySuccessHistory.set(capability.key, checkedAt);
      }

      const lastSuccessAt = capabilitySuccessHistory.get(capability.key) ?? null;
      const health: TelemetryCapability["health"] = !capability.supported
        ? "unsupported"
        : isHealthySnapshot
          ? "healthy"
          : "degraded";

      return {
        ...capability,
        checkedAt,
        lastSuccessAt,
        health,
      };
    },
  );

  return {
    ...snapshot,
    capabilities,
  };
}

function deriveProviderState(snapshot: SystemSnapshot): ProviderHealthState {
  const supportedCapabilities = snapshot.capabilities.filter(
    (capability) => capability.supported,
  );

  if (supportedCapabilities.length === 0) {
    return "unsupported";
  }

  return !snapshot.isStale && !snapshot.errorMessage ? "healthy" : "degraded";
}

function providerStateMessage(
  state: ProviderHealthState,
  snapshot: SystemSnapshot,
): string {
  if (state === "healthy") {
    return snapshot.source === "tauri"
      ? `Live host telemetry via ${snapshot.hostLabel}`
      : `Browser fallback telemetry via ${snapshot.hostLabel}`;
  }

  if (state === "degraded") {
    return snapshot.errorMessage ?? "Using degraded telemetry mode";
  }

  return "No supported telemetry providers detected";
}

export function useSystemMetrics(): UseSystemMetricsResult {
  const [snapshot, setSnapshot] = useState<SystemSnapshot>(() =>
    buildBrowserFallbackSnapshot(),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [providerEvents, setProviderEvents] = useState<ProviderLifecycleEvent[]>([]);

  const trendHistoryRef = useRef<Map<string, number[]>>(new Map());
  const capabilitySuccessRef = useRef<Map<string, number>>(new Map());
  const metricStateRegistryRef = useRef<Map<string, MetricTemporalState>>(new Map());
  const lastGoodRef = useRef<SystemSnapshot | null>(null);
  const providerStateRef = useRef<ProviderHealthState | null>(null);

  useEffect(() => {
    let mounted = true;
    let timerId: number | undefined;
    let failures = 0;

    const schedule = () => {
      const backoffFactor = Math.min(failures, MAX_BACKOFF_FACTOR);
      const delay = BASE_REFRESH_INTERVAL_MS * 2 ** backoffFactor;
      timerId = window.setTimeout(tick, delay);
    };

    const tick = async () => {
      const nextSnapshot = await fetchSystemSnapshot();
      if (!mounted) {
        return;
      }

      if (
        nextSnapshot.source === "tauri" ||
        (nextSnapshot.source === "browser-fallback" && !nextSnapshot.errorMessage)
      ) {
        failures = 0;
        setRetryCount(0);
        const withTrend = enrichWithTrend(nextSnapshot, trendHistoryRef.current);
        const withAnalysis = enrichWithAnalysis(withTrend, metricStateRegistryRef.current);
        const enriched = enrichCapabilities(withAnalysis, capabilitySuccessRef.current);
        const state = deriveProviderState(enriched);
        if (providerStateRef.current !== state) {
          providerStateRef.current = state;
          setProviderEvents((previous) =>
            [
              ...previous,
              {
                at: enriched.collectedAt,
                state,
                message: providerStateMessage(state, enriched),
              },
            ].slice(-PROVIDER_EVENT_WINDOW),
          );
        }
        lastGoodRef.current = enriched;
        setSnapshot(enriched);
        setIsLoading(false);
        schedule();
        return;
      }

      failures += 1;
      setRetryCount(failures);

      const now = Date.now();
      const isStale =
        !lastGoodRef.current || now - lastGoodRef.current.collectedAt > STALE_AFTER_MS;

      const fallbackBase = lastGoodRef.current
        ? {
          ...lastGoodRef.current,
          collectedAt: now,
          source: "browser-fallback" as const,
          isStale,
          errorMessage:
            nextSnapshot.errorMessage ?? "Unable to refresh host metrics from Tauri",
        }
        : nextSnapshot;

      const withTrend = enrichWithTrend(fallbackBase, trendHistoryRef.current);
      const withAnalysis = enrichWithAnalysis(withTrend, metricStateRegistryRef.current);
      const enriched = enrichCapabilities(withAnalysis, capabilitySuccessRef.current);
      const state = deriveProviderState(enriched);
      if (providerStateRef.current !== state) {
        providerStateRef.current = state;
        setProviderEvents((previous) =>
          [
            ...previous,
            {
              at: enriched.collectedAt,
              state,
              message: providerStateMessage(state, enriched),
            },
          ].slice(-PROVIDER_EVENT_WINDOW),
        );
      }
      setSnapshot(enriched);
      setIsLoading(false);
      schedule();
    };

    void tick();

    return () => {
      mounted = false;
      if (timerId) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  return useMemo(
    () => ({
      snapshot,
      isLoading,
      retryCount,
      providerEvents,
    }),
    [snapshot, isLoading, retryCount, providerEvents],
  );
}
