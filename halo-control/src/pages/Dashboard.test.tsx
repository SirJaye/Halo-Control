import { render, screen } from "@testing-library/react";
import Dashboard from "./Dashboard";
import { vi } from "vitest";
import { describe, expect, it } from "vitest";

const mockUseSystemMetrics = vi.fn(() => ({
    isLoading: false,
    retryCount: 0,
    providerEvents: [
      {
        at: 1_710_000_000_000,
        state: "healthy",
        message: "Live host telemetry via test-host",
      },
      {
        at: 1_710_000_001_000,
        state: "degraded",
        message: "Using degraded telemetry mode",
      },
    ],
    snapshot: {
      collectedAt: 1_710_000_000_000,
      samplingRateMs: 5_000,
      dataConfidence: {
        score: 0.87,
        label: "high",
        sourceLabel: "Native host telemetry",
      },
      source: "tauri",
      hostLabel: "test-host",
      isStale: false,
      sensors: [
        {
          id: "cpu-cores",
          label: "CPU Cores",
          category: "cpu",
          priority: 80,
          reliabilityScore: 0.95,
          source: "native",
          provider: "sysinfo",
          supported: true,
          note: "Detected logical cores",
          samplingRateMs: 5_000,
        },
        {
          id: "status",
          label: "Connectivity",
          category: "system",
          priority: 50,
          reliabilityScore: 0.7,
          source: "derived",
          provider: "browser",
          supported: true,
          note: "Connectivity state",
          samplingRateMs: 5_000,
        },
      ],
      capabilities: [
        {
          key: "cpu",
          supported: true,
          provider: "sysinfo",
          note: "available",
          health: "healthy",
          checkedAt: 1_710_000_000_000,
          lastSuccessAt: 1_710_000_000_000,
        },
        {
          key: "gpu",
          supported: false,
          provider: "none",
          note: "not available",
          health: "unsupported",
          checkedAt: 1_710_000_000_000,
          lastSuccessAt: null,
        },
      ],
      metrics: [
        {
          id: "cpu-cores",
          sensorId: "cpu-cores",
          title: "CPU Cores",
          value: "8",
          hint: "Detected logical cores",
          status: "ok",
          trendDelta: 1.2,
          trendPoints: [5, 6, 8],
        },
        {
          id: "status",
          sensorId: "status",
          title: "Connectivity",
          value: "Online",
          hint: "1920x1080 viewport",
          status: "ok",
          trendDelta: null,
          trendPoints: [],
        },
      ],
    },
  }));

vi.mock("../hooks/useSystemMetrics", () => ({
  useSystemMetrics: () => mockUseSystemMetrics(),
}));

describe("Dashboard", () => {
  it("renders metrics from the system metrics hook", () => {
    mockUseSystemMetrics.mockImplementationOnce(() => ({
      isLoading: false,
      retryCount: 0,
      providerEvents: [
        {
          at: 1_710_000_000_000,
          state: "healthy",
          message: "Live host telemetry via test-host",
        },
        {
          at: 1_710_000_001_000,
          state: "degraded",
          message: "Using degraded telemetry mode",
        },
      ],
      snapshot: {
        collectedAt: 1_710_000_000_000,
        samplingRateMs: 5_000,
        dataConfidence: {
          score: 0.87,
          label: "high",
          sourceLabel: "Native host telemetry",
        },
        source: "tauri",
        hostLabel: "test-host",
        isStale: false,
        sensors: [
          {
            id: "cpu-cores",
            label: "CPU Cores",
            category: "cpu",
            priority: 80,
            reliabilityScore: 0.95,
            source: "native",
            provider: "sysinfo",
            supported: true,
            note: "Detected logical cores",
            samplingRateMs: 5_000,
          },
          {
            id: "status",
            label: "Connectivity",
            category: "system",
            priority: 50,
            reliabilityScore: 0.7,
            source: "derived",
            provider: "browser",
            supported: true,
            note: "Connectivity state",
            samplingRateMs: 5_000,
          },
        ],
        capabilities: [
          {
            key: "cpu",
            supported: true,
            provider: "sysinfo",
            note: "available",
            health: "healthy",
            checkedAt: 1_710_000_000_000,
            lastSuccessAt: 1_710_000_000_000,
          },
          {
            key: "gpu",
            supported: false,
            provider: "none",
            note: "not available",
            health: "unsupported",
            checkedAt: 1_710_000_000_000,
            lastSuccessAt: null,
          },
        ],
        metrics: [
          {
            id: "cpu-cores",
            sensorId: "cpu-cores",
            title: "CPU Cores",
            value: "8",
            hint: "Detected logical cores",
            status: "ok",
            trendDelta: 1.2,
            trendPoints: [5, 6, 8],
          },
          {
            id: "status",
            sensorId: "status",
            title: "Connectivity",
            value: "Online",
            hint: "1920x1080 viewport",
            status: "ok",
            trendDelta: null,
            trendPoints: [],
          },
        ],
      },
    }));

    render(<Dashboard />);

    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getAllByText("CPU Cores").length).toBeGreaterThan(0);
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getAllByText("Connectivity").length).toBeGreaterThan(0);
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.getByText("Telemetry: 1/2 capabilities")).toBeInTheDocument();
    expect(screen.getByText("Confidence: high (87%)")).toBeInTheDocument();
    expect(screen.getAllByText("Sampling: 5000 ms").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Provider: sysinfo").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Provider: none").length).toBeGreaterThan(0);
    expect(screen.getByText("Source: native")).toBeInTheDocument();
    expect(screen.getByText("Priority: 80")).toBeInTheDocument();
    expect(screen.getAllByText("healthy")).toHaveLength(2);
    expect(screen.getByText("unsupported")).toBeInTheDocument();
    expect(screen.getByText("Last success: Never")).toBeInTheDocument();
    expect(screen.getByText("Live host telemetry via test-host")).toBeInTheDocument();
    expect(screen.getByText("Using degraded telemetry mode")).toBeInTheDocument();
  });

  it("hides unsupported capability and sensor cards in clean browser fallback mode", () => {
    mockUseSystemMetrics.mockImplementationOnce(() => ({
      isLoading: false,
      retryCount: 0,
      providerEvents: [
        {
          at: 1_710_000_000_000,
          state: "healthy",
          message: "Browser fallback telemetry via Local Browser",
        },
      ],
      snapshot: {
        collectedAt: 1_710_000_000_000,
        samplingRateMs: 5_000,
        dataConfidence: {
          score: 0.48,
          label: "low",
          sourceLabel: "Browser fallback telemetry",
        },
        source: "browser-fallback",
        hostLabel: "Local Browser",
        isStale: false,
        sensors: [
          {
            id: "cpu-cores",
            label: "CPU Cores",
            category: "cpu",
            priority: 80,
            reliabilityScore: 0.68,
            source: "fallback",
            provider: "browser",
            supported: true,
            note: "Estimated from browser APIs",
            samplingRateMs: 5_000,
          },
          {
            id: "gpu-suite",
            label: "GPU Telemetry",
            category: "gpu",
            priority: 95,
            reliabilityScore: 0.15,
            source: "fallback",
            provider: "none",
            supported: false,
            note: "Unavailable in browser fallback mode",
            samplingRateMs: 5_000,
          },
        ],
        capabilities: [
          {
            key: "cpu",
            supported: true,
            provider: "browser",
            note: "Estimated from browser APIs",
            health: "healthy",
            checkedAt: 1_710_000_000_000,
            lastSuccessAt: 1_710_000_000_000,
          },
          {
            key: "gpu",
            supported: false,
            provider: "none",
            note: "Unavailable in browser fallback mode",
            health: "unsupported",
            checkedAt: 1_710_000_000_000,
            lastSuccessAt: null,
          },
        ],
        metrics: [
          {
            id: "cpu-cores",
            sensorId: "cpu-cores",
            title: "CPU Cores",
            value: "8",
            hint: "Browser fallback",
            status: "warn",
            trendDelta: null,
            trendPoints: [],
          },
        ],
      },
    }));

    render(<Dashboard />);

    expect(screen.getByText("Limited telemetry (sandboxed environment)")).toBeInTheDocument();
    expect(screen.queryByText("GPU Telemetry")).not.toBeInTheDocument();
    expect(screen.queryByText("unsupported")).not.toBeInTheDocument();
  });
});
