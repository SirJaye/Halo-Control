import type { SystemMetric } from "../../types/metrics";

type MetricCardProps = {
  metric: SystemMetric;
};

export default function MetricCard({ metric }: MetricCardProps) {
  return (
    <article className={`card card-${metric.status}`}>
      <p className="card-title">{metric.label}</p>
      <p className="card-value">{metric.value}</p>
      {metric.detail && <p className="card-hint">{metric.detail}</p>}
      <p className="card-meta">{metric.source}</p>
    </article>
  );
}
