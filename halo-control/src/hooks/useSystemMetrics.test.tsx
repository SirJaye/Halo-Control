import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSystemMetrics } from "./useSystemMetrics";

vi.mock("../services/systemMetrics", () => ({
  buildBrowserFallbackSnapshot: vi.fn(() => ({
    metrics: [],
    sensors: [],
    capabilities: [],
    dataConfidence: {
      score: 0.48,
      label: "low",
      sourceLabel: "Browser fallback telemetry",
    },
    samplingRateMs: 5_000,
    collectedAt: 1_710_000_000_000,
    source: "browser-fallback",
    hostLabel: "fallback",
    isStale: true,
    errorMessage: "init",
  })),
  fetchSystemSnapshot: vi.fn(),
}));

import { fetchSystemSnapshot } from "../services/systemMetrics";

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
});

function lastEventState(events: { state: string }[]): string | undefined {
  if (events.length === 0) {
    return undefined;
  }

  return events[events.length - 1]?.state;
}

describe("useSystemMetrics", () => {
  it("hydrates with tauri data and keeps retries at zero", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_710_000_000_000));
    vi.mocked(fetchSystemSnapshot).mockResolvedValueOnce({
      metrics: [
        {
          id: "cpu-usage",
          sensorId: "cpu-usage",
          title: "CPU Usage",
          value: "42.1%",
          hint: "8 cores",
          status: "ok",
          trendPoints: [],
          trendDelta: null,
        },
      ],
      sensors: [
        {
          id: "cpu-usage",
          label: "CPU Usage",
          category: "cpu",
          unit: "pct",
          priority: 100,
          reliabilityScore: 0.97,
          source: "native",
          provider: "sysinfo",
          supported: true,
          note: "ok",
          samplingRateMs: 5_000,
        },
      ],
      capabilities: [
        {
          key: "cpu",
          supported: true,
          provider: "sysinfo",
          note: "ok",
        },
      ],
      dataConfidence: {
        score: 0.92,
        label: "high",
        sourceLabel: "Native host telemetry",
      },
      samplingRateMs: 5_000,
      collectedAt: 1_710_000_000_001,
      source: "tauri",
      hostLabel: "halo-host",
      isStale: false,
    });

    const { result } = renderHook(() => useSystemMetrics());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.snapshot.source).toBe("tauri");
    expect(result.current.retryCount).toBe(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.providerEvents).toHaveLength(1);
    expect(result.current.providerEvents[0].state).toBe("healthy");

    vi.useRealTimers();
  });

  it("treats clean browser fallback as healthy telemetry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_710_000_000_000));
    vi.mocked(fetchSystemSnapshot).mockResolvedValueOnce({
      metrics: [],
      sensors: [],
      capabilities: [
        {
          key: "cpu",
          supported: true,
          provider: "browser",
          note: "Estimated from browser APIs",
        },
      ],
      dataConfidence: {
        score: 0.48,
        label: "low",
        sourceLabel: "Browser fallback telemetry",
      },
      samplingRateMs: 5_000,
      collectedAt: 1_710_000_000_001,
      source: "browser-fallback",
      hostLabel: "Local Browser",
      isStale: false,
    });

    const { result } = renderHook(() => useSystemMetrics());

    await act(async () => {
      await flush();
    });

    expect(result.current.snapshot.source).toBe("browser-fallback");
    expect(result.current.retryCount).toBe(0);
    expect(result.current.providerEvents[0]?.state).toBe("healthy");

    vi.useRealTimers();
  });

  it("applies exponential backoff when repeated failures occur", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_710_000_000_000));

    vi.mocked(fetchSystemSnapshot)
      .mockResolvedValueOnce({
        metrics: [],
        sensors: [],
        capabilities: [],
        dataConfidence: {
          score: 0.48,
          label: "low",
          sourceLabel: "Browser fallback telemetry",
        },
        samplingRateMs: 5_000,
        collectedAt: 1_710_000_000_001,
        source: "browser-fallback",
        hostLabel: "fallback",
        isStale: true,
        errorMessage: "first",
      })
      .mockResolvedValueOnce({
        metrics: [],
        sensors: [],
        capabilities: [],
        dataConfidence: {
          score: 0.48,
          label: "low",
          sourceLabel: "Browser fallback telemetry",
        },
        samplingRateMs: 5_000,
        collectedAt: 1_710_000_010_001,
        source: "browser-fallback",
        hostLabel: "fallback",
        isStale: true,
        errorMessage: "second",
      });

    const { result } = renderHook(() => useSystemMetrics());

    await act(async () => {
      await flush();
    });

    expect(result.current.retryCount).toBe(1);
    expect(vi.mocked(fetchSystemSnapshot)).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(9_999);
      await flush();
    });

    expect(vi.mocked(fetchSystemSnapshot)).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
      await flush();
    });

    expect(vi.mocked(fetchSystemSnapshot)).toHaveBeenCalledTimes(2);
    expect(result.current.retryCount).toBe(2);
    expect(lastEventState(result.current.providerEvents)).toBe("unsupported");

    vi.useRealTimers();
  });

  it("marks stale during fallback and recovers to healthy when tauri resumes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_710_000_000_000));

    vi.mocked(fetchSystemSnapshot)
      .mockResolvedValueOnce({
        metrics: [
          {
            id: "cpu-usage",
            sensorId: "cpu-usage",
            title: "CPU Usage",
            value: "12.1%",
            hint: "8 cores",
            status: "ok",
            trendPoints: [],
            trendDelta: null,
          },
        ],
        sensors: [
          {
            id: "cpu-usage",
            label: "CPU Usage",
            category: "cpu",
            unit: "pct",
            priority: 100,
            reliabilityScore: 0.97,
            source: "native",
            provider: "sysinfo",
            supported: true,
            note: "ok",
            samplingRateMs: 5_000,
          },
        ],
        capabilities: [
          {
            key: "cpu",
            supported: true,
            provider: "sysinfo",
            note: "ok",
          },
        ],
        dataConfidence: {
          score: 0.9,
          label: "high",
          sourceLabel: "Native host telemetry",
        },
        samplingRateMs: 5_000,
        collectedAt: 1_710_000_000_000,
        source: "tauri",
        hostLabel: "halo-host",
        isStale: false,
      })
      .mockResolvedValueOnce({
        metrics: [],
        sensors: [],
        capabilities: [
          {
            key: "cpu",
            supported: true,
            provider: "sysinfo",
            note: "ok",
          },
        ],
        dataConfidence: {
          score: 0.48,
          label: "low",
          sourceLabel: "Browser fallback telemetry",
        },
        samplingRateMs: 5_000,
        collectedAt: 1_710_000_005_000,
        source: "browser-fallback",
        hostLabel: "fallback",
        isStale: true,
        errorMessage: "temporary failure",
      })
      .mockResolvedValueOnce({
        metrics: [
          {
            id: "cpu-usage",
            sensorId: "cpu-usage",
            title: "CPU Usage",
            value: "22.4%",
            hint: "8 cores",
            status: "ok",
            trendPoints: [],
            trendDelta: null,
          },
        ],
        sensors: [
          {
            id: "cpu-usage",
            label: "CPU Usage",
            category: "cpu",
            unit: "pct",
            priority: 100,
            reliabilityScore: 0.97,
            source: "native",
            provider: "sysinfo",
            supported: true,
            note: "ok",
            samplingRateMs: 5_000,
          },
        ],
        capabilities: [
          {
            key: "cpu",
            supported: true,
            provider: "sysinfo",
            note: "ok",
          },
        ],
        dataConfidence: {
          score: 0.9,
          label: "high",
          sourceLabel: "Native host telemetry",
        },
        samplingRateMs: 5_000,
        collectedAt: 1_710_000_020_000,
        source: "tauri",
        hostLabel: "halo-host",
        isStale: false,
      });

    const { result } = renderHook(() => useSystemMetrics());

    await act(async () => {
      await flush();
    });

    expect(result.current.snapshot.source).toBe("tauri");
    expect(lastEventState(result.current.providerEvents)).toBe("healthy");

    await act(async () => {
      vi.advanceTimersByTime(5_000);
      await flush();
    });

    expect(result.current.retryCount).toBe(1);
    expect(result.current.snapshot.isStale).toBe(false);
    expect(lastEventState(result.current.providerEvents)).toBe("degraded");

    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await flush();
    });

    expect(result.current.retryCount).toBe(0);
    expect(result.current.snapshot.source).toBe("tauri");
    expect(lastEventState(result.current.providerEvents)).toBe("healthy");

    vi.useRealTimers();
  });
});
