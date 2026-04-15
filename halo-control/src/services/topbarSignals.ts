// ---------------------------------------------------------------------------
// topbarSignals.ts — presentation adapter between interpretMetric and Topbar
//
// Responsibilities:
//   - Map MetricTemporalState into TopbarSignal shape
//   - Filter out low-value states (brief, normal steady)
//   - Suppress dominated signals
//   - Merge compatible signals (e.g. CPU + GPU high load → "High system load")
//   - Return a ranked, display-ready TopbarSignal[]
//
// Does NOT own: thresholds, banding, transitions, direction, phrase text.
// Those belong to systemAnalysis.ts.
// ---------------------------------------------------------------------------

import type { SeverityBand } from "../types/metrics";
import type { Direction, MetricTemporalState } from "./systemAnalysis";

export type TopbarSeverity = "normal" | "elevated" | "high" | "critical";
export type TopbarMetric = "cpu" | "memory" | "gpu" | "temperature";
export type TopbarKind =
	| "entered"
	| "sustained"
	| "persistent"
	| "escalated"
	| "deescalated"
	| "recovered"
	| "brief"
	| "steady";

export type TopbarSignal = {
	id: string;
	/** Original metric ID — used for deduplication and interruption rules. */
	sourceMetricId?: string;
	metric: TopbarMetric;
	severity: TopbarSeverity;
	kind: TopbarKind;
	message: string;
	timestamp: number;
};

export type InterpretedMetric = {
	metricId: string;
	type: TopbarMetric;
	state: MetricTemporalState;
	text: string;
	severity: SeverityBand;
	timestamp: number;
};

// ---------------------------------------------------------------------------
// Scoring weights (used for suppression and ranking)
// ---------------------------------------------------------------------------

const SEVERITY_WEIGHT: Record<TopbarSeverity, number> = {
	normal: 0,
	elevated: 1,
	high: 2,
	critical: 3,
};

const METRIC_WEIGHT: Record<TopbarMetric, number> = {
	temperature: 4,
	cpu: 3,
	gpu: 3,
	memory: 2,
};

const KIND_WEIGHT: Record<TopbarKind, number> = {
	escalated: 5,
	entered: 4,
	persistent: 3,
	sustained: 2,
	deescalated: 2,
	recovered: 2,
	brief: 1,
	steady: 0,
};

export function getSignalScore(signal: TopbarSignal): number {
	return (
		SEVERITY_WEIGHT[signal.severity] * 100 +
		METRIC_WEIGHT[signal.metric] * 10 +
		KIND_WEIGHT[signal.kind]
	);
}

// ---------------------------------------------------------------------------
// Metric ID → TopbarMetric mapping
// ---------------------------------------------------------------------------

export function detectTopbarMetric(metricId: string): TopbarMetric | null {
	const id = metricId.toLowerCase();
	if (id.includes("temp")) return "temperature";
	if (id.startsWith("cpu")) return "cpu";
	if (id.startsWith("gpu")) return "gpu";
	if (
		id.startsWith("memory") ||
		id.startsWith("device-memory") ||
		id.startsWith("js-heap")
	) {
		return "memory";
	}
	return null;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function toTopbarSignal(metric: InterpretedMetric): TopbarSignal | null {
	if (!metric.text) return null;

	return {
		id: `${metric.type}:${metric.state.transition}:${metric.severity}`,
		sourceMetricId: metric.metricId,
		metric: metric.type,
		severity: metric.severity,
		kind: metric.state.transition,
		message: metric.text,
		timestamp: metric.timestamp,
	};
}

function isMeaningfulSteadyState(
	severity: TopbarSeverity,
	direction: Direction,
	metric: TopbarMetric,
): boolean {
	if (severity === "normal") return false;
	if (severity === "critical") return true;
	if (direction === "rising") return true;
	if (metric === "temperature" && severity === "high") return true;
	return false;
}

function shouldKeepSignal(signal: TopbarSignal, state: MetricTemporalState): boolean {
	// brief spikes are noise at the top bar level
	if (signal.kind === "brief") return false;

	if (signal.kind === "steady") {
		return isMeaningfulSteadyState(signal.severity, state.direction, signal.metric);
	}

	return true;
}

// ---------------------------------------------------------------------------
// Suppression
// ---------------------------------------------------------------------------

function suppressSignals(
	signals: Array<{ signal: TopbarSignal; state: MetricTemporalState }>,
): Array<{ signal: TopbarSignal; state: MetricTemporalState }> {
	if (!signals.length) return [];

	const sorted = [...signals].sort(
		(a, b) => getSignalScore(b.signal) - getSignalScore(a.signal),
	);

	const highestSeverity = sorted[0]?.signal.severity ?? "normal";
	const hasIssue = highestSeverity !== "normal";

	return sorted.filter(({ signal }) => {
		// Drop normal-severity signals when anything meaningful is active
		if (hasIssue && signal.severity === "normal") return false;

		// Drop CPU elevated/high signals when temperature is dominating at high or above
		if (
			signal.metric === "cpu" &&
			(signal.severity === "elevated" || signal.severity === "high")
		) {
			const thermalDominates = sorted.some(
				(entry) =>
					entry.signal.metric === "temperature" &&
					SEVERITY_WEIGHT[entry.signal.severity] >= SEVERITY_WEIGHT.high,
			);
			if (thermalDominates) return false;
		}

		return true;
	});
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

function mergeSignals(
	signals: Array<{ signal: TopbarSignal; state: MetricTemporalState }>,
): TopbarSignal[] {
	const cpu = signals.find(
		(entry) =>
			entry.signal.metric === "cpu" &&
			entry.signal.severity === "high" &&
			(entry.signal.kind === "steady" ||
				entry.signal.kind === "sustained" ||
				entry.signal.kind === "persistent"),
	);

	const gpu = signals.find(
		(entry) =>
			entry.signal.metric === "gpu" &&
			entry.signal.severity === "high" &&
			(entry.signal.kind === "steady" ||
				entry.signal.kind === "sustained" ||
				entry.signal.kind === "persistent"),
	);

	if (cpu && gpu) {
		const merged: TopbarSignal = {
			id: `merged:system-load:${Math.max(cpu.signal.timestamp, gpu.signal.timestamp)}`,
			metric: "cpu",
			severity: "high",
			kind: "steady",
			message: "High system load",
			timestamp: Math.max(cpu.signal.timestamp, gpu.signal.timestamp),
		};

		return [
			merged,
			...signals
				.filter(
					(entry) =>
						entry.signal.id !== cpu.signal.id &&
						entry.signal.id !== gpu.signal.id,
				)
				.map((entry) => entry.signal),
		];
	}

	return signals.map((entry) => entry.signal);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build the final ranked signal list for the top bar from already-interpreted metrics.
 * Pass only currently active metrics (one entry per metric ID).
 */
export function buildTopbarSignals(metrics: InterpretedMetric[]): TopbarSignal[] {
	const mapped = metrics
		.map((metric) => {
			const signal = toTopbarSignal(metric);
			if (!signal) return null;
			if (!shouldKeepSignal(signal, metric.state)) return null;
			return { signal, state: metric.state };
		})
		.filter(
			(value): value is { signal: TopbarSignal; state: MetricTemporalState } =>
				Boolean(value),
		);

	const suppressed = suppressSignals(mapped);
	const merged = mergeSignals(suppressed);

	return merged.sort((a, b) => {
		const scoreDelta = getSignalScore(b) - getSignalScore(a);
		if (scoreDelta !== 0) return scoreDelta;
		return b.timestamp - a.timestamp;
	});
}
