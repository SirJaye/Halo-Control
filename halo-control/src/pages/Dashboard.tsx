import Sidebar from "../components/layout/Sidebar";
import Topbar from "../components/layout/Topbar";
import MetricCard from "../components/dashboard/MetricCard";
import { useSystemMetrics } from "../hooks/useSystemMetrics";
import {
  getPrimaryTelemetryCards,
  getUnavailableCapabilities,
} from "../services/systemAnalysis";

export default function Dashboard() {
  const { snapshot, loading, error } = useSystemMetrics();

  if (loading && !snapshot) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="main">
          <p className="loading-label">Loading telemetry...</p>
        </main>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="main">
          <p className="error-label">{error ?? "No telemetry data"}</p>
        </main>
      </div>
    );
  }

  const availableCount = snapshot.capabilities.filter((c) => c.available).length;
  const capabilitySummary = `${availableCount}/${snapshot.capabilities.length} capabilities`;
  const isBrowserMode = snapshot.mode === "browser";
  const unavailable = getUnavailableCapabilities(snapshot);
  const cards = getPrimaryTelemetryCards(snapshot);

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="main">
        <Topbar
          title="Dashboard"
          collectedAt={snapshot.collectedAt}
          mode={snapshot.mode}
          host={snapshot.host}
          loading={loading}
          capabilitySummary={capabilitySummary}
          confidence={snapshot.confidence}
        />

        {error && (
          <section className="status-banner" role="status">
            <p>{error}</p>
          </section>
        )}

        {isBrowserMode && (
          <div className="telemetry-banner">
            {snapshot.confidence.summary}
          </div>
        )}

        {!isBrowserMode && unavailable.length === 0 && (
          <section className="status-banner status-banner-muted" role="status">
            <p>All telemetry capabilities available.</p>
          </section>
        )}

        <section className="capability-grid" aria-label="Telemetry capabilities">
          {snapshot.capabilities
            .filter((cap) => isBrowserMode ? cap.available : true)
            .map((cap) => (
              <article
                key={cap.id}
                className={`capability-card ${cap.available ? "supported" : "unsupported"}`}
              >
                <div className="capability-head">
                  <p className="capability-key">{cap.label}</p>
                  <span className={`capability-health capability-health-${cap.available ? "healthy" : "unsupported"}`}>
                    {cap.available ? "available" : "unavailable"}
                  </span>
                </div>
                <p className="capability-note">{cap.reason ?? (cap.available ? "Active" : "Not available")}</p>
              </article>
            ))}
        </section>

        <section className="grid">
          {cards.map((metric) => (
            <MetricCard key={metric.id} metric={metric} />
          ))}
        </section>
      </main>
    </div>
  );
}
