import type { SystemSnapshot, TelemetryCapability } from "../types/metrics";

type BrowserNavigator = Navigator & {
  deviceMemory?: number;
};

function getCapabilities(): TelemetryCapability[] {
  return [
    {
      id: "cpu",
      label: "CPU",
      available: typeof navigator.hardwareConcurrency === "number",
      source: "browser",
    },
    {
      id: "memory",
      label: "Memory",
      available: typeof (navigator as BrowserNavigator).deviceMemory === "number",
      source: "browser",
    },
    {
      id: "gpu",
      label: "GPU",
      available: false,
      source: "browser",
      reason: "Sandboxed browser environment",
    },
    {
      id: "disk",
      label: "Disk",
      available: false,
      source: "browser",
      reason: "Sandboxed browser environment",
    },
    {
      id: "motherboard",
      label: "Motherboard",
      available: false,
      source: "browser",
      reason: "Sandboxed browser environment",
    },
  ];
}

export async function fetchBrowserSystemSnapshot(): Promise<SystemSnapshot> {
  const now = new Date().toISOString();
  const nav = navigator as BrowserNavigator;
  const cores = navigator.hardwareConcurrency;
  const memory = nav.deviceMemory;

  return {
    collectedAt: now,
    mode: "browser",
    metrics: [
      {
        id: "cpu_cores",
        label: "CPU",
        value: cores ? `${cores} threads` : "Unavailable",
        status: "stable",
        source: "browser",
        updatedAt: now,
      },
      {
        id: "memory_estimate",
        label: "Memory",
        value: memory ? `~${memory} GB` : "Unavailable",
        status: "stable",
        source: "browser",
        updatedAt: now,
      },
    ],
    capabilities: getCapabilities(),
    confidence: {
      level: "low",
      score: 48,
      summary: "Limited telemetry (sandboxed environment)",
    },
    host: {
      environment: "browser",
      label: "Local Browser",
    },
  };
}
