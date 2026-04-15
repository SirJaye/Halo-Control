import { invoke } from "@tauri-apps/api/core";
import type {
  SystemSnapshot,
  TelemetryCapability,
  SystemMetric,
  MetricStatus,
} from "../types/metrics";

type NativeGpuInfo = {
  name: string;
  driver_version: string;
  adapter_ram_gb: string;
};

type NativeDiskInfo = {
  model: string;
  interface_type: string;
  size_gb: string;
  serial_number: string;
};

type NativeMotherboardInfo = {
  manufacturer: string;
  product: string;
  serial_number: string;
  version: string;
};

type NativeSystemMetrics = {
  gpu: NativeGpuInfo[];
  disks: NativeDiskInfo[];
  motherboard: NativeMotherboardInfo;
};

function buildMetric(
  id: string,
  label: string,
  value: string,
  status: MetricStatus = "stable",
  detail?: string,
): SystemMetric {
  return {
    id,
    label,
    value,
    status,
    detail,
    source: "native",
    updatedAt: new Date().toISOString(),
  };
}

function buildCapabilities(payload: NativeSystemMetrics): TelemetryCapability[] {
  return [
    {
      id: "gpu",
      label: "GPU",
      available: Array.isArray(payload.gpu) && payload.gpu.length > 0,
      source: "native",
    },
    {
      id: "disk",
      label: "Disk",
      available: Array.isArray(payload.disks) && payload.disks.length > 0,
      source: "native",
    },
    {
      id: "motherboard",
      label: "Motherboard",
      available: Boolean(payload.motherboard?.product),
      source: "native",
    },
  ];
}

function buildMetrics(payload: NativeSystemMetrics): SystemMetric[] {
  const metrics: SystemMetric[] = [];

  const primaryGpu = payload.gpu?.[0];
  if (primaryGpu) {
    metrics.push(
      buildMetric(
        "gpu_name",
        "GPU",
        primaryGpu.name || "Unknown",
        "stable",
        `Driver ${primaryGpu.driver_version || "Unknown"} · VRAM ${primaryGpu.adapter_ram_gb || "Unknown"} GB`,
      ),
    );
  }

  const primaryDisk = payload.disks?.[0];
  if (primaryDisk) {
    metrics.push(
      buildMetric(
        "disk_primary",
        "Disk",
        primaryDisk.model || "Unknown",
        "stable",
        `${primaryDisk.size_gb || "Unknown"} GB · ${primaryDisk.interface_type || "Unknown"}`,
      ),
    );
  }

  if (payload.motherboard) {
    const board = payload.motherboard;
    metrics.push(
      buildMetric(
        "motherboard",
        "Motherboard",
        board.product || "Unknown",
        "stable",
        `${board.manufacturer || "Unknown"} · ${board.version || "Unknown"}`,
      ),
    );
  }

  return metrics;
}

export async function fetchNativeSystemSnapshot(): Promise<SystemSnapshot> {
  const payload = await invoke<NativeSystemMetrics>("get_system_metrics");
  const now = new Date().toISOString();

  return {
    collectedAt: now,
    mode: "native",
    metrics: buildMetrics(payload),
    capabilities: buildCapabilities(payload),
    confidence: {
      level: "high",
      score: 92,
      summary: "Full system access enabled",
    },
    host: {
      environment: "tauri",
      label: "Native shell",
    },
  };
}
