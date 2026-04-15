import type {
  DataConfidence,
  SystemMetric,
  SystemSnapshot,
  TelemetrySensor,
  TelemetryCapability,
} from "../types/metrics";

type NavigatorWithExtras = Navigator & {
  deviceMemory?: number;
  platform?: string;
  connection?: {
    effectiveType?: string;
    downlink?: number;
  };
  storage?: {
    estimate?: () => Promise<{
      usage?: number;
      quota?: number;
    }>;
    persisted?: () => Promise<boolean>;
  };
  userAgentData?: {
    platform?: string;
  };
};

type PerformanceWithMemory = Performance & {
  memory?: {
    usedJSHeapSize?: number;
  };
};

type HostMetricReading = {
  id: string;
  sensorId: string;
  title: string;
  value: number | null;
  unit?: string;
  hint: string;
  status: "ok" | "warn" | "error";
};

type HostTelemetrySensor = TelemetrySensor;

type HostDataConfidence = DataConfidence;

type HostMetricsSnapshot = {
  metrics: HostMetricReading[];
  sensors: HostTelemetrySensor[];
  capabilities: TelemetryCapability[];
  dataConfidence: HostDataConfidence;
  samplingRateMs: number;
  collectedAt: number;
  hostLabel: string;
  source: "tauri";
};

type BrowserFallbackOptions = {
  isStale?: boolean;
};

type BrowserGpuTelemetry = {
  supported: boolean;
  provider: string;
  renderer: string;
  vendor: string;
  apiLabel: string;
};

type BrowserStorageTelemetry = {
  supported: boolean;
  provider: string;
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
};

type BrowserMotherboardTelemetry = {
  supported: boolean;
  provider: string;
  platform: string;
  note: string;
};

const REQUIRED_CAPABILITY_KEYS = [
  "cpu",
  "memory",
  "gpu",
  "disk",
  "network",
  "motherboard",
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHostMetricReading(value: unknown): value is HostMetricReading {
  if (!isObject(value)) {
    return false;
  }

  const status = value.status;
  const validStatus = status === "ok" || status === "warn" || status === "error";

  return (
    typeof value.id === "string" &&
    typeof value.sensorId === "string" &&
    typeof value.title === "string" &&
    (typeof value.value === "number" || value.value === null) &&
    (typeof value.unit === "string" || typeof value.unit === "undefined") &&
    typeof value.hint === "string" &&
    validStatus
  );
}

function isTelemetrySensor(value: unknown): value is HostTelemetrySensor {
  const source = isObject(value) ? value.source : undefined;

  return (
    isObject(value) &&
    typeof value.id === "string" &&
    typeof value.label === "string" &&
    typeof value.category === "string" &&
    (typeof value.unit === "string" || typeof value.unit === "undefined") &&
    typeof value.priority === "number" &&
    typeof value.reliabilityScore === "number" &&
    (source === "native" || source === "fallback" || source === "derived") &&
    typeof value.provider === "string" &&
    typeof value.supported === "boolean" &&
    typeof value.note === "string" &&
    typeof value.samplingRateMs === "number"
  );
}

function isTelemetryCapability(value: unknown): value is TelemetryCapability {
  return (
    isObject(value) &&
    typeof value.key === "string" &&
    typeof value.supported === "boolean" &&
    typeof value.provider === "string" &&
    typeof value.note === "string"
  );
}

function isDataConfidence(value: unknown): value is HostDataConfidence {
  return (
    isObject(value) &&
    typeof value.score === "number" &&
    (value.label === "high" || value.label === "medium" || value.label === "low") &&
    typeof value.sourceLabel === "string"
  );
}

function hasUniqueKeys(values: string[]): boolean {
  return new Set(values).size === values.length;
}

function isHostMetricsSnapshot(value: unknown): value is HostMetricsSnapshot {
  if (!isObject(value)) {
    return false;
  }

  if (
    value.source !== "tauri" ||
    typeof value.hostLabel !== "string" ||
    typeof value.collectedAt !== "number" ||
    typeof value.samplingRateMs !== "number" ||
    !Array.isArray(value.metrics) ||
    !Array.isArray(value.sensors) ||
    !isDataConfidence(value.dataConfidence) ||
    !Array.isArray(value.capabilities)
  ) {
    return false;
  }

  if (!value.metrics.every(isHostMetricReading)) {
    return false;
  }

  if (!value.sensors.every(isTelemetrySensor)) {
    return false;
  }

  if (!value.capabilities.every(isTelemetryCapability)) {
    return false;
  }

  const metricIds = value.metrics.map((metric) => metric.id);
  const sensorIds = value.sensors.map((sensor) => sensor.id);
  const capabilityKeys = value.capabilities.map((capability) => capability.key);

  if (
    !hasUniqueKeys(metricIds) ||
    !hasUniqueKeys(sensorIds) ||
    !hasUniqueKeys(capabilityKeys)
  ) {
    return false;
  }

  if (!value.metrics.every((metric) => sensorIds.includes(metric.sensorId))) {
    return false;
  }

  return REQUIRED_CAPABILITY_KEYS.every((required) => capabilityKeys.includes(required));
}

function toFixedValue(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "n/a";
}

function formatHeapSize(bytes?: number): string {
  if (!bytes || bytes <= 0) {
    return "n/a";
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatStorageBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) {
    return "n/a";
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function toDisplayValue(value: number | null, unit?: string): string {
  if (value === null || Number.isNaN(value)) {
    return "n/a";
  }

  if (!unit) {
    return `${value}`;
  }

  if (unit === "pct") {
    return `${toFixedValue(value, 1)}%`;
  }

  if (unit === "mb") {
    return `${toFixedValue(value, 1)} MB`;
  }

  if (unit === "gb") {
    return `${toFixedValue(value, 1)} GB`;
  }

  if (unit === "mbps") {
    return `${toFixedValue(value, 2)} MB/s`;
  }

  if (unit === "w") {
    return `${toFixedValue(value, 1)} W`;
  }

  return `${toFixedValue(value, 1)} ${unit}`;
}

function isTauriRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  const tauriWindow = window as Window & {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };

  return Boolean(tauriWindow.__TAURI__ || tauriWindow.__TAURI_INTERNALS__);
}

function detectBrowserGpuTelemetry(): BrowserGpuTelemetry {
  if (typeof document === "undefined") {
    return {
      supported: false,
      provider: "none",
      renderer: "n/a",
      vendor: "n/a",
      apiLabel: "Unavailable",
    };
  }

  const canvas = document.createElement("canvas");
  let context: RenderingContext | null = null;

  try {
    context =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl");
  } catch {
    context = null;
  }

  if (!context) {
    return {
      supported: false,
      provider: "none",
      renderer: "n/a",
      vendor: "n/a",
      apiLabel: "Unavailable",
    };
  }

  const gl = context as WebGLRenderingContext | WebGL2RenderingContext;
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(
    debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER),
  );
  const vendor = String(
    debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
      : gl.getParameter(gl.VENDOR),
  );

  return {
    supported: true,
    provider: "browser",
    renderer,
    vendor,
    apiLabel:
      typeof WebGL2RenderingContext !== "undefined" &&
      context instanceof WebGL2RenderingContext
        ? "WebGL2"
        : "WebGL",
  };
}

async function detectBrowserStorageTelemetry(): Promise<BrowserStorageTelemetry> {
  const nav = navigator as NavigatorWithExtras;

  if (!nav.storage?.estimate) {
    return {
      supported: false,
      provider: "none",
      usageBytes: null,
      quotaBytes: null,
      persisted: null,
    };
  }

  try {
    const estimate = await nav.storage.estimate();
    const persisted = nav.storage.persisted ? await nav.storage.persisted() : null;

    return {
      supported: true,
      provider: "browser",
      usageBytes: estimate.usage ?? null,
      quotaBytes: estimate.quota ?? null,
      persisted,
    };
  } catch {
    return {
      supported: false,
      provider: "none",
      usageBytes: null,
      quotaBytes: null,
      persisted: null,
    };
  }
}

function detectBrowserMotherboardTelemetry(): BrowserMotherboardTelemetry {
  const nav = navigator as NavigatorWithExtras;
  const platform = nav.userAgentData?.platform ?? nav.platform ?? "Browser sandbox";

  return {
    supported: true,
    provider: "browser",
    platform,
    note: "Platform profile only; board-level sensors are not exposed to the browser sandbox",
  };
}

async function buildEnhancedBrowserFallbackSnapshot(
  now = Date.now(),
  errorMessage?: string,
  options?: BrowserFallbackOptions,
): Promise<SystemSnapshot> {
  const snapshot = buildBrowserFallbackSnapshot(now, errorMessage, options);
  const gpu = detectBrowserGpuTelemetry();
  const storage = await detectBrowserStorageTelemetry();
  const motherboard = detectBrowserMotherboardTelemetry();

  const sensors: TelemetrySensor[] = [
    ...snapshot.sensors.filter(
      (sensor) =>
        sensor.id !== "gpu-suite" &&
        sensor.id !== "disk-suite" &&
        sensor.id !== "motherboard-temperature",
    ),
    {
      id: "gpu-renderer",
      label: "GPU Renderer",
      category: "gpu",
      priority: 95,
      reliabilityScore: 0.34,
      source: "derived",
      provider: gpu.provider,
      supported: gpu.supported,
      note: gpu.supported
        ? "Renderer identity from the active WebGL adapter"
        : "WebGL renderer identity unavailable",
      samplingRateMs: 5000,
    },
    {
      id: "disk-storage-quota",
      label: "Browser Storage Quota",
      category: "disk",
      unit: "gb",
      priority: 70,
      reliabilityScore: 0.32,
      source: "derived",
      provider: storage.provider,
      supported: storage.supported,
      note: storage.supported
        ? "Quota exposed by the Storage Manager API"
        : "Storage quota unavailable in this browser",
      samplingRateMs: 5000,
    },
    {
      id: "motherboard-platform",
      label: "Platform Profile",
      category: "motherboard",
      priority: 62,
      reliabilityScore: 0.22,
      source: "derived",
      provider: motherboard.provider,
      supported: motherboard.supported,
      note: motherboard.note,
      samplingRateMs: 5000,
    },
  ];

  const metrics: SystemMetric[] = [
    ...snapshot.metrics,
    {
      id: "gpu-renderer",
      sensorId: "gpu-renderer",
      title: "GPU Renderer",
      value: gpu.renderer,
      hint: `${gpu.apiLabel} • ${gpu.vendor}`,
      status: gpu.supported ? "ok" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "disk-storage-used",
      sensorId: "disk-storage-quota",
      title: "Browser Storage Used",
      value: formatStorageBytes(storage.usageBytes),
      hint: storage.persisted === null
        ? "Storage Manager API"
        : storage.persisted
          ? "Persistent storage granted"
          : "Persistent storage not granted",
      status: storage.supported ? "ok" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "disk-storage-quota",
      sensorId: "disk-storage-quota",
      title: "Browser Storage Quota",
      value: formatStorageBytes(storage.quotaBytes),
      hint: "Origin quota, not full physical disk capacity",
      status: storage.supported ? "ok" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "motherboard-platform",
      sensorId: "motherboard-platform",
      title: "Platform Profile",
      value: motherboard.platform,
      hint: motherboard.note,
      status: "warn",
      trendDelta: null,
      trendPoints: [],
    },
  ];

  const capabilities: TelemetryCapability[] = snapshot.capabilities.map((capability) => {
    if (capability.key === "gpu") {
      return {
        ...capability,
        supported: gpu.supported,
        provider: gpu.provider,
        note: gpu.supported
          ? "Renderer identity from WebGL"
          : "WebGL telemetry unavailable in this browser",
      };
    }

    if (capability.key === "disk") {
      return {
        ...capability,
        supported: storage.supported,
        provider: storage.provider,
        note: storage.supported
          ? "Browser storage usage and quota via Storage Manager"
          : "Storage Manager API unavailable in this browser",
      };
    }

    if (capability.key === "motherboard") {
      return {
        ...capability,
        supported: motherboard.supported,
        provider: motherboard.provider,
        note: motherboard.note,
      };
    }

    return capability;
  });

  return {
    ...snapshot,
    sensors,
    metrics,
    capabilities,
    dataConfidence: {
      ...snapshot.dataConfidence,
      score: 0.58,
      label: "medium",
    },
  };
}

export function buildSnapshotFromHostPayload(
  payload: HostMetricsSnapshot,
): SystemSnapshot {
  const metrics: SystemMetric[] = payload.metrics.map((metric) => ({
    id: metric.id,
    sensorId: metric.sensorId,
    title: metric.title,
    value: toDisplayValue(metric.value, metric.unit),
    hint: metric.hint,
    status: metric.status,
    trendDelta: null,
    trendPoints: [],
  }));

  return {
    metrics,
    sensors: payload.sensors,
    capabilities: payload.capabilities,
    dataConfidence: payload.dataConfidence,
    samplingRateMs: payload.samplingRateMs,
    collectedAt: payload.collectedAt,
    source: payload.source,
    hostLabel: payload.hostLabel,
    isStale: false,
  };
}

export function buildBrowserFallbackSnapshot(
  now = Date.now(),
  errorMessage?: string,
  options?: BrowserFallbackOptions,
): SystemSnapshot {
  const nav = navigator as NavigatorWithExtras;
  const perf = performance as PerformanceWithMemory;
  const cores = nav.hardwareConcurrency ?? 0;
  const memoryGB = nav.deviceMemory;
  const downlink = nav.connection?.downlink;
  const linkType = nav.connection?.effectiveType ?? "unknown";
  const heap = perf.memory?.usedJSHeapSize;
  const uptimeSeconds = Math.floor(performance.now() / 1000);

  const sensors: TelemetrySensor[] = [
    {
      id: "cpu-cores",
      label: "CPU Cores",
      category: "cpu",
      priority: 78,
      reliabilityScore: 0.68,
      source: "fallback",
      provider: "browser",
      supported: cores > 0,
      note: "Estimated from navigator.hardwareConcurrency",
      samplingRateMs: 5000,
    },
    {
      id: "device-memory",
      label: "Device Memory",
      category: "memory",
      unit: "gb",
      priority: 72,
      reliabilityScore: 0.6,
      source: "fallback",
      provider: "browser",
      supported: Boolean(memoryGB),
      note: "Estimated from navigator.deviceMemory",
      samplingRateMs: 5000,
    },
    {
      id: "network-throughput",
      label: "Network Throughput",
      category: "network",
      priority: 66,
      reliabilityScore: 0.48,
      source: "fallback",
      provider: "browser",
      supported: Boolean(downlink),
      note: "Connection estimate from Network Information API",
      samplingRateMs: 5000,
    },
    {
      id: "js-heap",
      label: "JS Heap",
      category: "runtime",
      unit: "mb",
      priority: 54,
      reliabilityScore: 0.56,
      source: "fallback",
      provider: "browser",
      supported: Boolean(heap),
      note: "Runtime memory exposed by the browser",
      samplingRateMs: 5000,
    },
    {
      id: "uptime",
      label: "Session Uptime",
      category: "system",
      unit: "s",
      priority: 40,
      reliabilityScore: 0.8,
      source: "derived",
      provider: "browser",
      supported: true,
      note: "Derived from performance.now()",
      samplingRateMs: 5000,
    },
    {
      id: "status",
      label: "Connectivity",
      category: "system",
      priority: 52,
      reliabilityScore: 0.74,
      source: "fallback",
      provider: "browser",
      supported: true,
      note: "Browser online/offline state",
      samplingRateMs: 5000,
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
      note: "Limited telemetry (sandboxed environment)",
      samplingRateMs: 5000,
    },
    {
      id: "disk-suite",
      label: "Disk Telemetry",
      category: "disk",
      priority: 70,
      reliabilityScore: 0.18,
      source: "fallback",
      provider: "none",
      supported: false,
      note: "Disk I/O and temperature need native access",
      samplingRateMs: 5000,
    },
    {
      id: "motherboard-temperature",
      label: "Motherboard Temperature",
      category: "motherboard",
      unit: "c",
      priority: 62,
      reliabilityScore: 0.12,
      source: "fallback",
      provider: "none",
      supported: false,
      note: "Motherboard sensors need native access",
      samplingRateMs: 5000,
    },
  ];

  const metrics: SystemMetric[] = [
    {
      id: "cpu-cores",
      sensorId: "cpu-cores",
      title: "CPU Cores",
      value: cores > 0 ? `${cores}` : "n/a",
      hint: "Browser fallback",
      status: cores > 0 ? "warn" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "device-memory",
      sensorId: "device-memory",
      title: "Device Memory",
      value: memoryGB ? `${memoryGB} GB` : "n/a",
      hint: "Browser fallback",
      status: memoryGB ? "warn" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "network",
      sensorId: "network-throughput",
      title: "Network",
      value: downlink ? `${toFixedValue(downlink, 1)} Mbps` : "n/a",
      hint: `Connection: ${linkType}`,
      status: nav.onLine ? "warn" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "js-heap",
      sensorId: "js-heap",
      title: "JS Heap",
      value: formatHeapSize(heap),
      hint: "Current runtime memory",
      status: heap ? "warn" : "error",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "uptime",
      sensorId: "uptime",
      title: "Session Uptime",
      value: `${uptimeSeconds}s`,
      hint: "Since tab load",
      status: "ok",
      trendDelta: null,
      trendPoints: [],
    },
    {
      id: "status",
      sensorId: "status",
      title: "Connectivity",
      value: nav.onLine ? "Online" : "Offline",
      hint: `${window.innerWidth}x${window.innerHeight} viewport`,
      status: nav.onLine ? "ok" : "error",
      trendDelta: null,
      trendPoints: [],
    },
  ];

  return {
    metrics,
    sensors,
    capabilities: [
      {
        key: "cpu",
        supported: true,
        provider: "browser",
        source: "fallback",
        note: "Estimated from browser APIs",
      },
      {
        key: "memory",
        supported: true,
        provider: "browser",
        source: "fallback",
        note: "Estimated from browser APIs",
      },
      {
        key: "gpu",
        supported: false,
        provider: "none",
        source: "fallback",
        note: "Limited telemetry (sandboxed environment)",
      },
      {
        key: "disk",
        supported: false,
        provider: "none",
        source: "fallback",
        note: "Limited telemetry (sandboxed environment)",
      },
      {
        key: "network",
        supported: Boolean(downlink),
        provider: "browser",
        source: "fallback",
        note: "Estimated from browser APIs",
      },
      {
        key: "motherboard",
        supported: false,
        provider: "none",
        source: "fallback",
        note: "Limited telemetry (sandboxed environment)",
      },
    ],
    dataConfidence: {
      score: 0.48,
      label: "low",
      sourceLabel: "Browser fallback telemetry",
    },
    samplingRateMs: 5000,
    collectedAt: now,
    source: "browser-fallback",
    hostLabel: "Local Browser",
    isStale: options?.isStale ?? Boolean(errorMessage),
    errorMessage,
  };
}

export async function fetchSystemSnapshot(): Promise<SystemSnapshot> {
  if (!isTauriRuntime()) {
    return buildEnhancedBrowserFallbackSnapshot(Date.now(), undefined, { isStale: false });
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const payload = await invoke("get_host_snapshot");
    if (!isHostMetricsSnapshot(payload)) {
      throw new Error("Invalid host metrics payload contract");
    }

    return buildSnapshotFromHostPayload(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to fetch host metrics";
    return buildEnhancedBrowserFallbackSnapshot(Date.now(), message, { isStale: true });
  }
}

// ---------------------------------------------------------------------------
// Native hardware detail commands (Tauri-only)
// ---------------------------------------------------------------------------

export type GpuInfo = {
  name: string;
  driver_version: string;
  adapter_ram_gb: string;
};

export type DiskInfo = {
  model: string;
  interface_type: string;
  size_gb: string;
  serial_number: string;
};

export type MotherboardInfo = {
  manufacturer: string;
  product: string;
  serial_number: string;
  version: string;
};

export async function getGpuInfo(): Promise<GpuInfo[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<GpuInfo[]>("get_gpu_info");
}

export async function getDiskInfo(): Promise<DiskInfo[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DiskInfo[]>("get_disk_info");
}

export async function getMotherboardInfo(): Promise<MotherboardInfo> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<MotherboardInfo>("get_motherboard_info");
}

// ---------------------------------------------------------------------------
// Unified hardware metrics (single round-trip)
// ---------------------------------------------------------------------------

export type SystemMetrics = {
  gpu: GpuInfo[];
  disks: DiskInfo[];
  motherboard: MotherboardInfo;
};

export async function loadSystemMetrics(): Promise<SystemMetrics> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<SystemMetrics>("get_system_metrics");
}

// ---------------------------------------------------------------------------
// Capability detection
// ---------------------------------------------------------------------------

export type NativeCapabilities = {
  gpu: boolean;
  disk: boolean;
  motherboard: boolean;
};

export async function loadCapabilities(): Promise<NativeCapabilities> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<NativeCapabilities>("get_capabilities");
}
