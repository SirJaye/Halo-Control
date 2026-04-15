import type { MetricInterpretation } from "../../types/metrics";

type MetricCardProps = {
	title: string;
	value: string;
	hint: string;
	meta: string;
	status: "ok" | "warn" | "error";
	trendPoints: number[];
	trendDelta: number | null;
	interpretation?: MetricInterpretation;
};

function normalizePoints(points: number[]): number[] {
	if (points.length === 0) {
		return [];
	}

	const max = Math.max(...points);
	const min = Math.min(...points);
	const span = max - min || 1;

	return points.map((point) => ((point - min) / span) * 100);
}

export default function MetricCard({
	title,
	value,
	hint,
	meta,
	status,
	trendPoints,
	trendDelta,
	interpretation,
}: MetricCardProps) {
	const normalizedPoints = normalizePoints(trendPoints);
	const trendClass =
		trendDelta === null ? "flat" : trendDelta >= 0 ? "up" : "down";

	return (
		<article className={`card card-${status}`}>
			<p className="card-title">{title}</p>
			<p className="card-value">{value}</p>
			{interpretation?.text && (
				<p className={`card-interpretation card-interpretation-${interpretation.severity}`}>
					{interpretation.text}
				</p>
			)}
			<p className="card-hint">{hint}</p>
			<p className="card-meta">{meta}</p>
			<div className="sparkline" aria-hidden="true">
				{normalizedPoints.map((point, index) => (
					<span
						key={`${title}-point-${index}`}
						className="sparkline-bar"
						style={{ height: `${Math.max(8, point)}%` }}
					/>
				))}
			</div>
			<p className={`trend trend-${trendClass}`}>
				{trendDelta === null ? "No trend yet" : `Trend ${trendDelta > 0 ? "+" : ""}${trendDelta}`}
			</p>
		</article>
	);
}
