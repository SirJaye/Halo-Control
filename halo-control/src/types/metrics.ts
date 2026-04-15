export type SeverityBand = "normal" | "elevated" | "high" | "critical";

type MetricDirection = "rising" | "falling" | "stable";
type MetricTransition =
  | "entered"
  | "sustained"
  | "persistent"
  | "escalated"
  | "deescalated"
  | "recovered"
  | "brief"
  | "steady";

export type MetricAnalysisState = {
  band: SeverityBand;
  previousBand: SeverityBand | null;
  transition: MetricTransition;
  direction: MetricDirection;
  enteredAt: number;
  durationMs: number;
  recentValues: number[];
};

export type MetricInterpretation = {
  text: string;
  severity: SeverityBand;
  transition: string;
  direction: string;
};

export type SensorCategory =
  | "cpu"
  | "gpu"
  | "memory"
  | "disk"
  | "network"
  | "motherboard"
  | "runtime"
  | "system";

export type SensorSource = "native" | "fallback" | "derived";

export type ConfidenceLabel = "high" | "medium" | "low";

export type TelemetrySensor = {
  id: string;
  label: string;
  category: SensorCategory;
  unit?: string;
  priority: number;
  reliabilityScore: number;
  source: SensorSource;
  provider: string;
  supported: boolean;
  note: string;
  samplingRateMs: number;
};

export type DataConfidence = {
  score: number;
  label: ConfidenceLabel;
  sourceLabel: string;
};

export type SystemMetric = {
  id: string;
  sensorId: string;
  title: string;
  value: string;
  hint: string;
  status: "ok" | "warn" | "error";
  trendPoints: number[];
  trendDelta: number | null;
  interpretation?: MetricInterpretation;
  analysisState?: MetricAnalysisState;
};

export type TelemetryCapability = {
  key: string;
  supported: boolean;
  provider: string;
  source?: SensorSource;
  note: string;
  health?: "healthy" | "degraded" | "unsupported";
  checkedAt?: number;
  lastSuccessAt?: number | null;
};

export type ProviderHealthState = "healthy" | "degraded" | "unsupported";

export type ProviderLifecycleEvent = {
  at: number;
  state: ProviderHealthState;
  message: string;
};

export type SystemSnapshot = {
  metrics: SystemMetric[];
  sensors: TelemetrySensor[];
  capabilities: TelemetryCapability[];
  dataConfidence: DataConfidence;
  samplingRateMs: number;
  collectedAt: number;
  source: "tauri" | "browser-fallback";
  hostLabel: string;
  isStale: boolean;
  errorMessage?: string;
};

export type UseSystemMetricsResult = {
  snapshot: SystemSnapshot;
  isLoading: boolean;
  retryCount: number;
  providerEvents: ProviderLifecycleEvent[];
};
