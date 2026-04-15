import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSystemMetrics } from "./useSystemMetrics";
import type { SystemSnapshot } from "../types/metrics";

vi.mock("../services/systemMetrics", () => ({
  fetchSystemSnapshot: vi.fn(),
  buildBrowserFallbackSnapshot: vi.fn(),
}));

import { fetchSystemSnapshot } from "../services/systemMetrics";

const browserSnapshot: SystemSnapshot = {
  collectedAt: new Date(1_710_000_000_000).toISOString(),
  mode: "browser",
  metrics: [],
  capabilities: [{ id: "cpu", label: "CPU", available: true, source: "browser" }],
  confidence: { level: "low", score: 48, summary: "Limited telemetry (sandboxed environment)" },
  host: { environment: "browser", label: "Local Browser" },
};

const nativeSnapshot: SystemSnapshot = {
  collectedAt: new Date(1_710_000_010_000).toISOString(),
  mode: "native",
  metrics: [
    { id: "gpu_name", label: "GPU", value: "RTX 4090", status: "stable", source: "native", updatedAt: new Date(1_710_000_010_000).toISOString() },
  ],
  capabilities: [{ id: "gpu", label: "GPU", available: true, source: "native" }],
  confidence: { level: "high", score: 92, summary: "Full system access enabled" },
  host: { environment: "tauri", label: "Native shell" },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useSystemMetrics", () => {
  it("starts loading and resolves with browser snapshot", async () => {
    vi.mocked(fetchSystemSnapshot).mockResolvedValueOnce(browserSnapshot);

    const { result } = renderHook(() => useSystemMetrics());

    expect(result.current.loading).toBe(true);
    expect(result.current.snapshot).toBeNull();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.snapshot?.mode).toBe("browser");
    expect(result.current.snapshot?.confidence.summary).toBe("Limited telemetry (sandboxed environment)");
    expect(result.current.error).toBeNull();
  });

  it("resolves with native snapshot in Tauri mode", async () => {
    vi.mocked(fetchSystemSnapshot).mockResolvedValueOnce(nativeSnapshot);

    const { result } = renderHook(() => useSystemMetrics());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.snapshot?.mode).toBe("native");
    expect(result.current.snapshot?.confidence.level).toBe("high");
    expect(result.current.snapshot?.metrics[0]?.id).toBe("gpu_name");
  });

  it("sets error when fetchSystemSnapshot throws", async () => {
    vi.mocked(fetchSystemSnapshot).mockRejectedValueOnce(new Error("network failure"));

    const { result } = renderHook(() => useSystemMetrics());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("network failure");
    expect(result.current.snapshot).toBeNull();
  });

  it("polls on interval and updates snapshot", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchSystemSnapshot)
      .mockResolvedValueOnce(browserSnapshot)
      .mockResolvedValueOnce(nativeSnapshot);

    const { result } = renderHook(() => useSystemMetrics());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.snapshot?.mode).toBe("browser");

    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.snapshot?.mode).toBe("native");

    vi.useRealTimers();
  });
});
