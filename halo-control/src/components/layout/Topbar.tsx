import { useEffect, useMemo, useRef, useState } from "react";
import type { TopbarSignal } from "../../services/topbarSignals";
import { getSignalScore } from "../../services/topbarSignals";
import type { ConfidenceLevel, TelemetryMode } from "../../types/metrics";

type TopbarSeverity = "normal" | "elevated" | "high" | "critical";

type TopbarProps = {
  title: string;
  collectedAt: string;
  mode: TelemetryMode;
  host: { environment: "browser" | "tauri"; label: string };
  loading: boolean;
  capabilitySummary: string;
  confidence: { level: ConfidenceLevel; score: number; summary: string };
  signals?: TopbarSignal[];
};

const SEVERITY_WEIGHT: Record<TopbarSeverity, number> = {
  normal: 0,
  elevated: 1,
  high: 2,
  critical: 3,
};

function sortSignals(signals: TopbarSignal[]): TopbarSignal[] {
  return [...signals].sort((a, b) => {
    const scoreDelta = getSignalScore(b) - getSignalScore(a);
    if (scoreDelta !== 0) return scoreDelta;
    return b.timestamp - a.timestamp;
  });
}

function getDwellMs(signal: TopbarSignal): number {
  if (signal.severity === "critical") return 6000;
  if (signal.severity === "high") return 4500;
  if (signal.severity === "elevated") return 3500;
  if (signal.kind === "recovered" || signal.kind === "deescalated") return 2500;
  return 3000;
}

function shouldInterrupt(current: TopbarSignal | null, incoming: TopbarSignal | null): boolean {
  if (!incoming) return false;
  if (!current) return true;

  if (incoming.severity === "critical" && current.id !== incoming.id) {
    return true;
  }

  if (
    incoming.kind === "escalated" &&
    SEVERITY_WEIGHT[incoming.severity] > SEVERITY_WEIGHT[current.severity]
  ) {
    return true;
  }

  if (
    (incoming.kind === "recovered" || incoming.kind === "deescalated") &&
    current.severity === "critical" &&
    incoming.metric === current.metric
  ) {
    return true;
  }

  if (
    incoming.metric === "temperature" &&
    SEVERITY_WEIGHT[incoming.severity] >= SEVERITY_WEIGHT.high &&
    current.metric !== "temperature"
  ) {
    return true;
  }

  return false;
}

function getStatusTone(signal: TopbarSignal | null): string {
  if (!signal) return "neutral";
  if (signal.severity === "critical") return "critical";
  if (signal.severity === "high") return "high";
  if (signal.severity === "elevated") return "elevated";
  return "neutral";
}

function formatUpdatedAt(collectedAt: string): string {
  return `Updated ${new Date(collectedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })}`;
}

export default function Topbar({
  title,
  collectedAt,
  mode,
  host,
  loading,
  capabilitySummary,
  confidence,
  signals = [],
}: TopbarProps) {
  const visibleSignals = useMemo(() => sortSignals(signals), [signals]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeSignal, setActiveSignal] = useState<TopbarSignal | null>(visibleSignals[0] ?? null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const nextPrimary = visibleSignals[0] ?? null;

    if (shouldInterrupt(activeSignal, nextPrimary)) {
      setActiveSignal(nextPrimary);
      setActiveIndex(0);
      return;
    }

    if (!activeSignal && nextPrimary) {
      setActiveSignal(nextPrimary);
      setActiveIndex(0);
      return;
    }

    if (!nextPrimary) {
      setActiveSignal(null);
      setActiveIndex(0);
    }
  }, [visibleSignals, activeSignal]);

  useEffect(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!visibleSignals.length) return;

    const current = visibleSignals[activeIndex] ?? visibleSignals[0];
    setActiveSignal(current);

    if (visibleSignals.length === 1 && current.severity === "critical") {
      return;
    }

    timerRef.current = window.setTimeout(() => {
      setActiveIndex((prev) => {
        if (!visibleSignals.length) return 0;
        return (prev + 1) % visibleSignals.length;
      });
    }, getDwellMs(current));

    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [visibleSignals, activeIndex]);

  const tone = getStatusTone(activeSignal);

  return (
    <header className={`topbar topbar--${tone}`}>
      <div className="topbar-main">
        <div className="topbar-title-group">
          <h1>{title}</h1>
          <p className="topbar-meta">
            Source: {confidence.summary} ({mode === "native" ? "Native Host" : "Browser Fallback"})
          </p>
        </div>

        <div className="topbar-status" aria-live="polite" aria-atomic="true">
          <span className={`topbar-status-dot topbar-status-dot--${tone}`} />
          <span className="topbar-status-label">
            {loading
              ? "Syncing metrics..."
              : activeSignal?.message ?? "System stable"}
          </span>
        </div>
      </div>

      <div className="topbar-right">
        <p className="topbar-meta">Host: {host.label}</p>
        <p className="topbar-meta">Telemetry: {capabilitySummary}</p>
        <p className="topbar-meta">
          Confidence: {confidence.level} ({confidence.score}%)
        </p>
        <p className="topbar-meta">
          {loading ? "Refreshing\u2026" : formatUpdatedAt(collectedAt)}
        </p>
      </div>
    </header>
  );
}
