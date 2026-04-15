import { describe, expect, it, vi, beforeEach } from "vitest";
import type { SystemSnapshot } from "../types/metrics";

vi.mock("./browserSystemMetrics", () => ({
  fetchBrowserSystemSnapshot: vi.fn(async (): Promise<SystemSnapshot> => ({
    collectedAt: new Date(1_710_000_000_000).toISOString(),
    mode: "browser",
    metrics: [
      { id: "cpu_cores", label: "CPU", value: "8 threads", status: "stable", source: "browser", updatedAt: new Date(1_710_000_000_000).toISOString() },
    ],
    capabilities: [
      { id: "cpu", label: "CPU", available: true, source: "browser" },
      { id: "gpu", label: "GPU", available: false, source: "browser", reason: "Sandboxed browser environment" },
    ],
    confidence: { level: "low", score: 48, summary: "Limited telemetry (sandboxed environment)" },
    host: { environment: "browser", label: "Local Browser" },
  })),
}));

vi.mock("./nativeSystemMetrics", () => ({
  fetchNativeSystemSnapshot: vi.fn(async (): Promise<SystemSnapshot> => ({
    collectedAt: new Date(1_710_000_000_000).toISOString(),
    mode: "native",
    metrics: [
      { id: "gpu_name", label: "GPU", value: "RTX 4090", status: "stable", source: "native", updatedAt: new Date(1_710_000_000_000).toISOString() },
    ],
    capabilities: [
      { id: "gpu", label: "GPU", available: true, source: "native" },
    ],
    confidence: { level: "high", score: 92, summary: "Full system access enabled" },
    host: { environment: "tauri", label: "Native shell" },
  })),
}));

import { fetchSystemSnapshot } from "./systemMetrics";
import { fetchBrowserSystemSnapshot } from "./browserSystemMetrics";
import { fetchNativeSystemSnapshot } from "./nativeSystemMetrics";

beforeEach(() => {
  vi.clearAllMocks();
  delete (window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"];
});

describe("fetchSystemSnapshot", () => {
  it("returns browser snapshot when Tauri runtime is unavailable", async () => {
    const snapshot = await fetchSystemSnapshot();

    expect(fetchBrowserSystemSnapshot).toHaveBeenCalledOnce();
    expect(fetchNativeSystemSnapshot).not.toHaveBeenCalled();
    expect(snapshot.mode).toBe("browser");
    expect(snapshot.confidence.summary).toBe("Limited telemetry (sandboxed environment)");
  });

  it("returns native snapshot when Tauri runtime is present", async () => {
    (window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"] = {};

    const snapshot = await fetchSystemSnapshot();

    expect(fetchNativeSystemSnapshot).toHaveBeenCalledOnce();
    expect(snapshot.mode).toBe("native");
    expect(snapshot.confidence.level).toBe("high");
  });

  it("falls back to browser snapshot when native throws", async () => {
    (window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"] = {};
    vi.mocked(fetchNativeSystemSnapshot).mockRejectedValueOnce(new Error("invoke failed"));

    const snapshot = await fetchSystemSnapshot();

    expect(snapshot.mode).toBe("browser");
  });
});
