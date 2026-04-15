import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBrowserFallbackSnapshot,
  buildSnapshotFromHostPayload,
  fetchSystemSnapshot,
} from "./systemMetrics";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";

beforeEach(() => {
  vi.clearAllMocks();
  delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe("buildSnapshotFromHostPayload", () => {
  it("maps host payload into dashboard metrics", () => {
    const snapshot = buildSnapshotFromHostPayload({
      source: "tauri",
      hostLabel: "halo-host",
      collectedAt: 1_710_000_000_000,
      samplingRateMs: 5_000,
      dataConfidence: {
        score: 0.91,
        label: "high",
        sourceLabel: "Native host telemetry",
      },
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
      metrics: [
        {
          id: "cpu-usage",
          sensorId: "cpu-usage",
          title: "CPU Usage",
          value: 44.1,
          unit: "pct",
          hint: "8 cores",
          status: "ok",
        },
      ],
    });

    expect(snapshot.source).toBe("tauri");
    expect(snapshot.hostLabel).toBe("halo-host");
    expect(snapshot.capabilities).toHaveLength(1);
    expect(snapshot.sensors).toHaveLength(1);
    expect(snapshot.dataConfidence.label).toBe("high");
    expect(snapshot.metrics[0].value).toBe("44.1%");
    expect(snapshot.metrics[0].trendPoints).toEqual([]);
  });
});

describe("fetchSystemSnapshot", () => {
  it("returns clean browser fallback when Tauri runtime is unavailable", async () => {
    const snapshot = await fetchSystemSnapshot();

    expect(snapshot.source).toBe("browser-fallback");
    expect(snapshot.isStale).toBe(false);
    expect(snapshot.errorMessage).toBeUndefined();
    expect(vi.mocked(invoke)).not.toHaveBeenCalled();
  });

  it("surfaces gpu, disk, and motherboard telemetry when browser APIs are available", async () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const originalStorage = (navigator as Navigator & { storage?: unknown }).storage;

    const mockContext = {
      getExtension: vi.fn(() => null),
      getParameter: vi.fn((parameter: number) => {
        if (parameter === 0x1F01) return "Browser GPU Renderer";
        if (parameter === 0x1F00) return "Browser GPU Vendor";
        return null;
      }),
      RENDERER: 0x1F01,
      VENDOR: 0x1F00,
    };

    try {
      HTMLCanvasElement.prototype.getContext = vi.fn((contextId: string) => {
        if (contextId === "webgl2" || contextId === "webgl") {
          return mockContext as unknown as RenderingContext;
        }

        return null;
      });

      Object.defineProperty(navigator, "storage", {
        configurable: true,
        value: {
          estimate: vi.fn().mockResolvedValue({
            usage: 512 * 1024 * 1024,
            quota: 4 * 1024 * 1024 * 1024,
          }),
          persisted: vi.fn().mockResolvedValue(true),
        },
      });

      const snapshot = await fetchSystemSnapshot();

      expect(snapshot.source).toBe("browser-fallback");
      expect(snapshot.capabilities.find((cap) => cap.key === "gpu")?.supported).toBe(true);
      expect(snapshot.capabilities.find((cap) => cap.key === "disk")?.supported).toBe(true);
      expect(snapshot.capabilities.find((cap) => cap.key === "motherboard")?.supported).toBe(true);
      expect(snapshot.metrics.some((metric) => metric.id === "gpu-renderer")).toBe(true);
      expect(snapshot.metrics.some((metric) => metric.id === "disk-storage-quota")).toBe(true);
      expect(snapshot.metrics.some((metric) => metric.id === "motherboard-platform")).toBe(true);
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;

      if (originalStorage === undefined) {
        delete (navigator as Navigator & { storage?: unknown }).storage;
      } else {
        Object.defineProperty(navigator, "storage", {
          configurable: true,
          value: originalStorage,
        });
      }
    }
  });

  it("falls back when tauri invoke fails", async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    vi.mocked(invoke).mockRejectedValueOnce(new Error("invoke failed"));

    const snapshot = await fetchSystemSnapshot();

    expect(snapshot.source).toBe("browser-fallback");
    expect(snapshot.isStale).toBe(true);
    expect(snapshot.errorMessage).toContain("invoke failed");
  });

  it("returns tauri snapshot when invoke succeeds", async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    vi.mocked(invoke).mockResolvedValueOnce({
      source: "tauri",
      hostLabel: "halo-host",
      collectedAt: 1_710_000_000_000,
      samplingRateMs: 5_000,
      dataConfidence: {
        score: 0.9,
        label: "high",
        sourceLabel: "Native host telemetry",
      },
      sensors: [
        {
          id: "memory-load",
          label: "Memory Load",
          category: "memory",
          unit: "pct",
          priority: 88,
          reliabilityScore: 0.93,
          source: "derived",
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
        {
          key: "memory",
          supported: true,
          provider: "sysinfo",
          note: "ok",
        },
        {
          key: "gpu",
          supported: false,
          provider: "none",
          note: "unsupported",
        },
        {
          key: "disk",
          supported: false,
          provider: "none",
          note: "unsupported",
        },
        {
          key: "network",
          supported: false,
          provider: "none",
          note: "unsupported",
        },
        {
          key: "motherboard",
          supported: false,
          provider: "none",
          note: "unsupported",
        },
      ],
      metrics: [
        {
          id: "memory-load",
          sensorId: "memory-load",
          title: "Memory Load",
          value: 67.2,
          unit: "pct",
          hint: "Host RAM utilization",
          status: "warn",
        },
      ],
    });

    const snapshot = await fetchSystemSnapshot();

    expect(snapshot.source).toBe("tauri");
    expect(snapshot.metrics[0].status).toBe("warn");
    expect(snapshot.capabilities).toHaveLength(6);
  });

  it("falls back when invoke returns invalid contract payload", async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    vi.mocked(invoke).mockResolvedValueOnce({
      source: "tauri",
      hostLabel: "halo-host",
      collectedAt: 1_710_000_000_000,
      samplingRateMs: 5_000,
      dataConfidence: {
        score: 0.9,
        label: "high",
        sourceLabel: "Native host telemetry",
      },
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
      metrics: [],
    });

    const snapshot = await fetchSystemSnapshot();

    expect(snapshot.source).toBe("browser-fallback");
    expect(snapshot.errorMessage).toContain("Invalid host metrics payload contract");
  });
});

describe("buildBrowserFallbackSnapshot", () => {
  it("creates a fallback payload with stale flag", () => {
    const snapshot = buildBrowserFallbackSnapshot(1_710_000_000_000, "failed");

    expect(snapshot.collectedAt).toBe(1_710_000_000_000);
    expect(snapshot.isStale).toBe(true);
    expect(snapshot.errorMessage).toBe("failed");
    expect(snapshot.capabilities.some((cap) => cap.key === "gpu")).toBe(
      true,
    );
    expect(snapshot.sensors.some((sensor) => sensor.id === "gpu-suite")).toBe(true);
    expect(snapshot.dataConfidence.label).toBe("low");
    expect(snapshot.metrics).toHaveLength(6);
  });

  it("creates a non-stale browser snapshot when no error is present", () => {
    const snapshot = buildBrowserFallbackSnapshot(1_710_000_000_000);

    expect(snapshot.isStale).toBe(false);
    expect(snapshot.errorMessage).toBeUndefined();
  });
});
