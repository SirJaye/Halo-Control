// SeverityBand is kept for systemAnalysis.ts and topbarSignals.ts compatibility.
export type SeverityBand = "normal" | "elevated" | "high" | "critical";

export type MetricStatus = "stable" | "elevated" | "high" | "critical" | "unsupported";

export type TelemetrySource = "browser" | "native";

export type TelemetryMode = "browser" | "native";

export type SystemMetric = {
  id: string;
  label: string;
  value: string;
  status: MetricStatus;
  detail?: string;
  source: TelemetrySource;
  updatedAt: string;
};

export type TelemetryCapability = {
  id: string;
  label: string;
  available: boolean;
  source: TelemetrySource;
  reason?: string;
};

export type ConfidenceLevel = "low" | "medium" | "high";

export type SystemSnapshot = {
  collectedAt: string;
  mode: TelemetryMode;
  metrics: SystemMetric[];
  capabilities: TelemetryCapability[];
  confidence: {
    level: ConfidenceLevel;
    score: number;
    summary: string;
  };
  host: {
    environment: "browser" | "tauri";
    label: string;
  };
};
