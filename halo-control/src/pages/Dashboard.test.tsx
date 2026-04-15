import { render, screen } from "@testing-library/react";
import Dashboard from "./Dashboard";
import { vi } from "vitest";
import { describe, expect, it } from "vitest";
import type { SystemSnapshot } from "../types/metrics";

const browserSnapshot: SystemSnapshot = {
  collectedAt: new Date(1_710_000_000_000).toISOString(),
  mode: "browser",
  metrics: [
    { id: "cpu_cores", label: "CPU", value: "8 threads", status: "stable", source: "browser", updatedAt: new Date(1_710_000_000_000).toISOString() },
    { id: "memory_estimate", label: "Memory", value: "~16 GB", status: "stable", source: "browser", updatedAt: new Date(1_710_000_000_000).toISOString() },
  ],
  capabilities: [
    { id: "cpu", label: "CPU", available: true, source: "browser" },
    { id: "memory", label: "Memory", available: true, source: "browser" },
    { id: "gpu", label: "GPU", available: false, source: "browser", reason: "Sandboxed browser environment" },
    { id: "disk", label: "Disk", available: false, source: "browser", reason: "Sandboxed browser environment" },
    { id: "motherboard", label: "Motherboard", available: false, source: "browser", reason: "Sandboxed browser environment" },
  ],
  confidence: { level: "low", score: 48, summary: "Limited telemetry (sandboxed environment)" },
  host: { environment: "browser", label: "Local Browser" },
};

const nativeSnapshot: SystemSnapshot = {
  collectedAt: new Date(1_710_000_000_000).toISOString(),
  mode: "native",
  metrics: [
    {
      id: "gpu_name",
      label: "GPU",
      value: "NVIDIA GeForce RTX 4070",
      status: "stable",
      source: "native",
      updatedAt: new Date().toISOString(),
      detail: "Driver 123.45 · VRAM 12 GB",
    },
    {
      id: "disk_primary",
      label: "Disk",
      value: "Samsung SSD",
      status: "stable",
      source: "native",
      updatedAt: new Date().toISOString(),
      detail: "1000 GB · NVMe",
    },
    {
      id: "motherboard",
      label: "Motherboard",
      value: "ROG STRIX",
      status: "stable",
      source: "native",
      updatedAt: new Date().toISOString(),
      detail: "ASUS · Rev 1.0",
    },
  ],
  capabilities: [
    { id: "gpu", label: "GPU", available: true, source: "native" },
    { id: "disk", label: "Disk", available: true, source: "native" },
    { id: "motherboard", label: "Motherboard", available: true, source: "native" },
  ],
  confidence: { level: "high", score: 92, summary: "Full system access enabled" },
  host: { environment: "tauri", label: "Native shell" },
};

vi.mock("../hooks/useSystemMetrics", () => ({
  useSystemMetrics: vi.fn(),
}));

import { useSystemMetrics } from "../hooks/useSystemMetrics";

describe("Dashboard", () => {
  it("shows confidence summary banner in browser mode", () => {
    vi.mocked(useSystemMetrics).mockReturnValue({ snapshot: browserSnapshot, loading: false, error: null });
    render(<Dashboard />);

    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(
      screen.getByText("Limited telemetry (sandboxed environment)"),
    ).toBeInTheDocument();
  });

  it("hides unavailable capability cards in browser mode", () => {
    vi.mocked(useSystemMetrics).mockReturnValue({ snapshot: browserSnapshot, loading: false, error: null });
    render(<Dashboard />);

    expect(screen.queryByText("GPU")).not.toBeInTheDocument();
    expect(screen.queryByText("Disk")).not.toBeInTheDocument();
    expect(screen.queryByText("Motherboard")).not.toBeInTheDocument();
    expect(screen.getAllByText("CPU").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Memory").length).toBeGreaterThan(0);
  });

  it("renders GPU, Disk, Motherboard cards in native mode without browser banner", () => {
    vi.mocked(useSystemMetrics).mockReturnValue({ snapshot: nativeSnapshot, loading: false, error: null });
    render(<Dashboard />);

    expect(screen.getAllByText("GPU").length).toBeGreaterThan(0);
    expect(screen.getByText("NVIDIA GeForce RTX 4070")).toBeInTheDocument();
    expect(screen.getAllByText("Disk").length).toBeGreaterThan(0);
    expect(screen.getByText("Samsung SSD")).toBeInTheDocument();
    expect(screen.getAllByText("Motherboard").length).toBeGreaterThan(0);
    expect(screen.getByText("ROG STRIX")).toBeInTheDocument();
    expect(screen.queryByText("Limited telemetry (sandboxed environment)")).not.toBeInTheDocument();
  });

  it("shows loading state when snapshot is null", () => {
    vi.mocked(useSystemMetrics).mockReturnValue({ snapshot: null, loading: true, error: null });
    render(<Dashboard />);

    expect(screen.getByText(/Loading telemetry/i)).toBeInTheDocument();
  });

  it("asserts browser snapshot contract shape", () => {
    expect(browserSnapshot.mode).toBe("browser");
    expect(browserSnapshot.confidence.summary).toBe("Limited telemetry (sandboxed environment)");
    const unavailable = browserSnapshot.capabilities.filter((c) => !c.available);
    expect(unavailable.map((c) => c.id)).toContain("gpu");
    expect(unavailable.map((c) => c.id)).toContain("disk");
    expect(unavailable.map((c) => c.id)).toContain("motherboard");
  });
});
