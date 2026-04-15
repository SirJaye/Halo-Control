import { useEffect } from "react";
import Sidebar from "../components/layout/Sidebar";
import Topbar from "../components/layout/Topbar";
import MetricCard from "../components/dashboard/MetricCard";
import { useSystemMetrics } from "../hooks/useSystemMetrics";
import type { TelemetrySensor } from "../types/metrics";
import { getGpuInfo, getDiskInfo, getMotherboardInfo, loadSystemMetrics } from "../services/systemMetrics";
import {
  buildTopbarSignals,
  detectTopbarMetric,
} from "../services/topbarSignals";
import type { InterpretedMetric } from "../services/topbarSignals";

function formatTime(timestamp?: number | null): string {
  if (!timestamp) {
    return "Never";
  }

  return new Date(timestamp).toLocaleTimeString();
}

export default function Dashboard() {
  const { snapshot, isLoading, retryCount, providerEvents } = useSystemMetrics();

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    async function loadNativeTelemetry() {
      try {
        const metrics = await loadSystemMetrics();
        console.log("GPU:", metrics.gpu);
        console.log("Disk:", metrics.disks);
        console.log("Motherboard:", metrics.motherboard);
      } catch (error) {
        console.error("Native telemetry failed:", error);
      }
    }
    loadNativeTelemetry();
  }, []);

  const sensorIndex = new Map<string, TelemetrySensor>(
    snapshot.sensors.map((sensor) => [sensor.id, sensor]),
  );
  const supportedCount = snapshot.capabilities.filter(
    (capability) => capability.supported,
  ).length;
  const unsupportedKeys = snapshot.capabilities
    .filter((capability) => !capability.supported)
    .map((capability) => capability.key);
  const capabilitySummary = `${supportedCount}/${snapshot.capabilities.length} capabilities`;
  const isCleanBrowserFallback = snapshot.source === "browser-fallback" && !snapshot.errorMessage;
  const unsupportedSummary = unsupportedKeys.length
    ? isCleanBrowserFallback
      ? `Limited telemetry (sandboxed environment)`
      : `Missing: ${unsupportedKeys.join(", ")}`
    : "All telemetry capabilities available.";

  const sortedCapabilities = [...snapshot.capabilities].sort((a, b) => {
    if (a.supported === b.supported) {
      return a.key.localeCompare(b.key);
    }

    return a.supported ? -1 : 1;
  });
  const sortedSensors = [...snapshot.sensors].sort((a, b) => {
    if (a.supported === b.supported) {
      return b.priority - a.priority || a.label.localeCompare(b.label);
    }

    return a.supported ? -1 : 1;
  });
  const interpretedMetrics: InterpretedMetric[] = snapshot.metrics.flatMap((metric) => {
    const type = detectTopbarMetric(metric.id);
    if (!type) return [];
    if (!metric.interpretation?.text || !metric.analysisState) return [];
    return [{
      metricId: metric.id,
      type,
      state: metric.analysisState,
      text: metric.interpretation.text,
      severity: metric.interpretation.severity,
      timestamp: snapshot.collectedAt,
    }];
  });
  const topbarSignals = buildTopbarSignals(interpretedMetrics);
  const visibleCapabilities = isCleanBrowserFallback
    ? sortedCapabilities.filter((capability) => capability.supported)
    : sortedCapabilities;
  const visibleSensors = isCleanBrowserFallback
    ? sortedSensors.filter((sensor) => sensor.supported)
    : sortedSensors;

  const sortedMetrics = [...snapshot.metrics].sort((a, b) => {
    const left = sensorIndex.get(a.sensorId);
    const right = sensorIndex.get(b.sensorId);
    const leftPriority = left?.priority ?? 0;
    const rightPriority = right?.priority ?? 0;

    if (leftPriority === rightPriority) {
      return a.title.localeCompare(b.title);
    }

    return rightPriority - leftPriority;
  });

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="main">
        <Topbar
          title="Dashboard"
          collectedAt={snapshot.collectedAt}
          source={snapshot.source}
          hostLabel={snapshot.hostLabel}
          isLoading={isLoading}
          capabilitySummary={capabilitySummary}
          confidenceLabel={snapshot.dataConfidence.label}
          confidenceScore={snapshot.dataConfidence.score}
          samplingRateMs={snapshot.samplingRateMs}
          sourceLabel={snapshot.dataConfidence.sourceLabel}
          signals={topbarSignals}
        />

        {(snapshot.isStale || snapshot.errorMessage) && (
          <section className="status-banner" role="status">
            <p>
              {snapshot.errorMessage ?? "Displaying stale data while reconnecting."}
            </p>
            {retryCount > 0 && <p>Retries: {retryCount}</p>}
          </section>
        )}

        <section className="status-banner status-banner-muted" role="status">
          <p>{unsupportedSummary}</p>
        </section>

        <section className="credibility-grid" aria-label="Data credibility overview">
          <article className="credibility-card">
            <p className="credibility-label">Data confidence</p>
            <p className="credibility-value">
              {snapshot.dataConfidence.label} ({Math.round(snapshot.dataConfidence.score * 100)}%)
            </p>
            <p className="credibility-note">Trust score weighted by supported sensor reliability.</p>
          </article>
          <article className="credibility-card">
            <p className="credibility-label">Source labeling</p>
            <p className="credibility-value">{snapshot.dataConfidence.sourceLabel}</p>
            <p className="credibility-note">Metrics are tagged by native, fallback, or derived origin.</p>
          </article>
          <article className="credibility-card">
            <p className="credibility-label">Sampling rate</p>
            <p className="credibility-value">{snapshot.samplingRateMs} ms</p>
            <p className="credibility-note">Displayed trend deltas are based on this polling interval.</p>
          </article>
        </section>

        {providerEvents.length > 0 && (
          <section className="provider-events" aria-label="Provider lifecycle events">
            {providerEvents.map((event, index) => (
              <article key={`${event.at}-${index}`} className="provider-event-item">
                <p className={`provider-event-state provider-event-${event.state}`}>
                  {event.state}
                </p>
                <p className="provider-event-time">{formatTime(event.at)}</p>
                <p className="provider-event-message">{event.message}</p>
              </article>
            ))}
          </section>
        )}

        <section className="capability-grid" aria-label="Telemetry capabilities">
          {visibleCapabilities.map((capability) => (
            <article
              key={capability.key}
              className={`capability-card ${capability.supported ? "supported" : "unsupported"}`}
            >
              <div className="capability-head">
                <p className="capability-key">{capability.key}</p>
                <span className={`capability-health capability-health-${capability.health ?? "unsupported"}`}>
                  {capability.health ?? "unsupported"}
                </span>
              </div>
              <p className="capability-provider">Provider: {capability.provider}</p>
              <p className="capability-provider">
                Last success: {formatTime(capability.lastSuccessAt)}
              </p>
              <p className="capability-note">{capability.note}</p>
            </article>
          ))}
        </section>

        <section className="sensor-grid" aria-label="Sensor registry">
          {visibleSensors.map((sensor) => (
            <article
              key={sensor.id}
              className={`sensor-card ${sensor.supported ? "supported" : "unsupported"}`}
            >
              <div className="sensor-head">
                <p className="sensor-label">{sensor.label}</p>
                <span className="sensor-category">{sensor.category}</span>
              </div>
              <p className="sensor-meta">ID: {sensor.id}</p>
              <p className="sensor-meta">Source: {sensor.source}</p>
              <p className="sensor-meta">Provider: {sensor.provider}</p>
              <p className="sensor-meta">Priority: {sensor.priority}</p>
              <p className="sensor-meta">
                Reliability: {Math.round(sensor.reliabilityScore * 100)}%
              </p>
              <p className="sensor-meta">Sampling: {sensor.samplingRateMs} ms</p>
              <p className="sensor-note">{sensor.note}</p>
            </article>
          ))}
        </section>

        <section className="grid">
          {sortedMetrics.map((metric) => {
            const sensor = sensorIndex.get(metric.sensorId);
            const meta = sensor
              ? `${sensor.source} • ${sensor.provider} • ${Math.round(sensor.reliabilityScore * 100)}% reliable`
              : "No sensor metadata";

            return (
              <MetricCard
                key={metric.id}
                title={metric.title}
                value={metric.value}
                hint={metric.hint}
                meta={meta}
                status={metric.status}
                trendPoints={metric.trendPoints}
                trendDelta={metric.trendDelta}
                interpretation={metric.interpretation}
              />
            );
          })}
        </section>
      </main>
    </div>
  );
}
