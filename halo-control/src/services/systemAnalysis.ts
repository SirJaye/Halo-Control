// ---------------------------------------------------------------------------
// systemAnalysis.ts — deterministic, rule-based metric interpretation layer
//
// All functions are pure. No AI, no randomness, no external dependencies.
// ---------------------------------------------------------------------------

import type { SeverityBand } from "../types/metrics";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TransitionType =
    | "entered"      // just entered a non-normal band (from normal)
    | "sustained"    // held non-normal band for >= 30 s
    | "persistent"   // held non-normal band for >= 2 min
    | "escalated"    // moved to a higher non-normal band
    | "deescalated"  // moved to a lower non-normal band (still not normal)
    | "recovered"    // returned to normal — displayed for RECOVERY_DISPLAY_MS then quiet
    | "brief"        // non-normal band lasted < 10 s before changing
    | "steady";      // continuing in current band without a notable transition

export type Direction = "rising" | "falling" | "stable";

export type MetricTemporalState = {
    band: SeverityBand;
    previousBand: SeverityBand | null;
    transition: TransitionType;
    direction: Direction;
    /** Timestamp (ms) when the current band was first entered. */
    enteredAt: number;
    /** How long (ms) the metric has been in the current band as of last analysis. */
    durationMs: number;
    /** Up to the last 6 parsed numeric values, oldest first. */
    recentValues: number[];
};

export type MetricThresholds = {
    elevated: number;
    high: number;
    critical: number;
};

/** Types that produce narrative output. disk/network/generic are tracked but silent. */
type NarrativeMetricType = "cpu" | "memory" | "gpu" | "temperature";
type AnalysisMetricType = NarrativeMetricType | "disk" | "network" | "generic";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BRIEF_THRESHOLD_MS = 10_000;
const SUSTAINED_THRESHOLD_MS = 30_000;
const PERSISTENT_THRESHOLD_MS = 120_000;
/** How long (ms) "recovered" transition persists before falling back to "steady". */
const RECOVERY_DISPLAY_MS = 20_000;

const MAX_RECENT_VALUES = 6;

const BAND_ORDER: Record<SeverityBand, number> = {
    normal: 0, elevated: 1, high: 2, critical: 3,
};

export const DEFAULT_THRESHOLDS: Record<AnalysisMetricType, MetricThresholds> = {
    cpu: { elevated: 50, high: 75, critical: 90 },
    memory: { elevated: 60, high: 80, critical: 95 },
    gpu: { elevated: 50, high: 75, critical: 90 },
    temperature: { elevated: 65, high: 80, critical: 95 },
    disk: { elevated: 40, high: 70, critical: 90 },
    network: { elevated: 40, high: 70, critical: 90 },
    generic: { elevated: 50, high: 75, critical: 90 },
};

/**
 * Per-type minimum absolute change (across last 6 values) to register direction.
 * Temperature and memory change slowly — use tighter thresholds.
 * CPU and GPU are volatile — use looser thresholds to avoid noise.
 */
const DIRECTION_THRESHOLDS: Record<AnalysisMetricType, number> = {
    cpu: 8,
    memory: 3,
    gpu: 8,
    temperature: 2,
    disk: 10,
    network: 15,
    generic: 5,
};

// ---------------------------------------------------------------------------
// Phrase tables
//
// Lookup key format (compound, colon-separated):
//   "transition:band:direction"  →  most specific
//   "transition:band"            →  band-level fallback
//   "transition"                 →  transition-level fallback
//
// Every string is a final, literal value. No runtime interpolation anywhere.
// ---------------------------------------------------------------------------

type PhraseMap = Readonly<Record<string, string>>;

/**
 * Null-safe phrase lookup. Tries progressively shorter compound keys.
 * Returns "" if no key matches (silent metric — treated as no-op by the UI).
 */
function lookup(table: PhraseMap, ...parts: string[]): string {
    for (let len = parts.length; len >= 1; len--) {
        const key = parts.slice(0, len).join(":");
        if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
    }
    return "";
}

// ---------------------------------------------------------------------------
// CPU phrases
// ---------------------------------------------------------------------------
const CPU_PHRASES: PhraseMap = {
    // Entered non-normal from normal
    "entered:elevated": "Load elevated",
    "entered:high": "High load",
    "entered:critical": "Near limit",

    // Time-based persistence within same band
    "sustained:elevated": "Sustained elevated load",
    "sustained:high": "Sustained high load",
    "sustained:critical": "Sustained near limit",
    "persistent:elevated": "Elevated load persists",
    "persistent:high": "High load persists",
    "persistent:critical": "Near limit persists",

    // Band changes within non-normal range
    "escalated:high": "Load escalating",
    "escalated:critical": "Approaching limit",
    "deescalated:elevated": "Load easing",

    // Recovery and brief
    "recovered": "Returned to normal",
    "brief": "Brief spike",

    // Steady — normal band, direction-aware
    "steady:normal:rising": "Load rising",
    "steady:normal:falling": "Load falling",
    "steady:normal": "Stable",

    // Steady — elevated band
    "steady:elevated:rising": "Load rising",
    "steady:elevated:falling": "Load easing",
    "steady:elevated": "Load elevated",

    // Steady — high band
    "steady:high:rising": "Load rising",
    "steady:high:falling": "Load easing",
    "steady:high": "High load",

    // Steady — critical band
    "steady:critical:rising": "Load rising",
    "steady:critical:falling": "Load easing",
    "steady:critical": "Near limit",
};

// ---------------------------------------------------------------------------
// Memory phrases
// ---------------------------------------------------------------------------
const MEMORY_PHRASES: PhraseMap = {
    "entered:elevated": "Memory pressure rising",
    "entered:high": "High memory pressure",
    "entered:critical": "Near capacity",

    "sustained:elevated": "Sustained memory pressure",
    "sustained:high": "Sustained high memory",
    "sustained:critical": "Sustained near capacity",
    "persistent:elevated": "Memory pressure persists",
    "persistent:high": "High memory persists",
    "persistent:critical": "Near capacity persists",

    "escalated:high": "Memory pressure increasing",
    "escalated:critical": "Approaching capacity",
    "deescalated:elevated": "Memory pressure easing",

    "recovered": "Returned to normal",
    "brief": "Brief memory spike",

    "steady:normal:rising": "Memory rising",
    "steady:normal:falling": "Memory freeing",
    "steady:normal": "Stable",

    "steady:elevated:rising": "Memory pressure increasing",
    "steady:elevated:falling": "Memory pressure easing",
    "steady:elevated": "Memory pressure elevated",

    "steady:high:rising": "Memory pressure increasing",
    "steady:high:falling": "Memory pressure easing",
    "steady:high": "High memory pressure",

    "steady:critical:rising": "Memory pressure increasing",
    "steady:critical:falling": "Memory pressure easing",
    "steady:critical": "Near capacity",
};

// ---------------------------------------------------------------------------
// GPU phrases
// ---------------------------------------------------------------------------
const GPU_PHRASES: PhraseMap = {
    "entered:elevated": "GPU load elevated",
    "entered:high": "High GPU load",
    "entered:critical": "GPU near limit",

    "sustained:elevated": "Sustained elevated GPU load",
    "sustained:high": "Sustained high GPU load",
    "sustained:critical": "Sustained GPU near limit",
    "persistent:elevated": "Elevated GPU load persists",
    "persistent:high": "High GPU load persists",
    "persistent:critical": "GPU near limit persists",

    "escalated:high": "GPU load escalating",
    "escalated:critical": "GPU approaching limit",
    "deescalated:elevated": "GPU load easing",

    "recovered": "Returned to normal",
    "brief": "Brief GPU spike",

    "steady:normal:rising": "GPU load rising",
    "steady:normal:falling": "GPU load falling",
    "steady:normal": "Stable",

    "steady:elevated:rising": "GPU load rising",
    "steady:elevated:falling": "GPU load easing",
    "steady:elevated": "GPU load elevated",

    "steady:high:rising": "GPU load rising",
    "steady:high:falling": "GPU load easing",
    "steady:high": "High GPU load",

    "steady:critical:rising": "GPU load rising",
    "steady:critical:falling": "GPU load easing",
    "steady:critical": "GPU near limit",
};

// ---------------------------------------------------------------------------
// Temperature phrases
// ---------------------------------------------------------------------------
const TEMPERATURE_PHRASES: PhraseMap = {
    "entered:elevated": "Temperature elevated",
    "entered:high": "High temperature",
    "entered:critical": "Near thermal limit",

    "sustained:elevated": "Sustained elevated temperature",
    "sustained:high": "Sustained high temperature",
    "sustained:critical": "Sustained near thermal limit",
    "persistent:elevated": "Elevated temperature persists",
    "persistent:high": "High temperature persists",
    "persistent:critical": "Near thermal limit persists",

    "escalated:high": "Temperature escalating",
    "escalated:critical": "Approaching thermal limit",
    "deescalated:elevated": "Temperature easing",

    "recovered": "Returned to normal",
    "brief": "Brief temperature spike",

    "steady:normal:rising": "Temperature rising",
    "steady:normal:falling": "Temperature falling",
    "steady:normal": "Temperature stable",

    "steady:elevated:rising": "Temperature rising",
    "steady:elevated:falling": "Temperature easing",
    "steady:elevated": "Temperature elevated",

    "steady:high:rising": "Temperature rising",
    "steady:high:falling": "Temperature easing",
    "steady:high": "High temperature",

    "steady:critical:rising": "Temperature rising",
    "steady:critical:falling": "Temperature easing",
    "steady:critical": "Near thermal limit",
};

const PHRASE_TABLES: Record<NarrativeMetricType, PhraseMap> = {
    cpu: CPU_PHRASES,
    memory: MEMORY_PHRASES,
    gpu: GPU_PHRASES,
    temperature: TEMPERATURE_PHRASES,
};

/**
 * The complete, frozen phrase inventory for all supported narrative metric types.
 * Export this to test, audit, and lock the vocabulary.
 * Grouped by metric type → compound key → literal phrase string.
 * Keys follow the pattern: "transition", "transition:band", or "transition:band:direction".
 */
export const PHRASE_INVENTORY: Readonly<Record<NarrativeMetricType, PhraseMap>> = PHRASE_TABLES;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function detectMetricType(metricId: string): AnalysisMetricType {
    const id = metricId.toLowerCase();
    // Temperature must be checked before cpu/gpu prefix matches
    if (id.includes("temp")) return "temperature";
    if (id.startsWith("cpu")) return "cpu";
    if (id.startsWith("gpu")) return "gpu";
    if (id.startsWith("memory") || id.startsWith("device-memory") || id.startsWith("js-heap")) return "memory";
    if (id.startsWith("disk")) return "disk";
    if (id.startsWith("network")) return "network";
    return "generic";
}

function isNarrativeType(type: AnalysisMetricType): type is NarrativeMetricType {
    return type === "cpu" || type === "memory" || type === "gpu" || type === "temperature";
}

// ---------------------------------------------------------------------------
// A. getSeverityBand
// ---------------------------------------------------------------------------

/**
 * Maps a numeric value to a severity band using configurable thresholds.
 * All comparisons are inclusive (>=).
 */
export function getSeverityBand(
    value: number,
    thresholds: MetricThresholds,
): SeverityBand {
    if (value >= thresholds.critical) return "critical";
    if (value >= thresholds.high) return "high";
    if (value >= thresholds.elevated) return "elevated";
    return "normal";
}

// ---------------------------------------------------------------------------
// B. resolveTransition
// ---------------------------------------------------------------------------

/**
 * Determines the transition type, enteredAt timestamp, and previousBand
 * given the previous temporal state and the newly observed band.
 *
 * Recovery window:
 *   After entering normal from non-normal, the "recovered" transition is kept
 *   for RECOVERY_DISPLAY_MS before dropping to "steady". This gives the UI a
 *   consistent window to display recovery text before going quiet.
 *
 * Transition rules:
 *   No previous state            → "entered" (non-normal) or "steady" (normal)
 *   Same band, < 30 s            → "steady"
 *   Same band, >= 30 s           → "sustained"
 *   Same band, >= 2 min          → "persistent"
 *   Within recovery window       → "recovered" (band = normal, staying normal)
 *   Band changed, prev was non-normal && lasted < 10 s → "brief"
 *   Band changed, new = normal   → "recovered"
 *   Band changed, new > prev     → "entered" (from normal) | "escalated" (from non-normal)
 *   Band changed, new < prev     → "deescalated"
 */
export function resolveTransition(
    previousState: MetricTemporalState | null,
    currentBand: SeverityBand,
    now: number,
): {
    transition: TransitionType;
    enteredAt: number;
    previousBand: SeverityBand | null;
} {
    if (previousState === null) {
        return {
            transition: currentBand === "normal" ? "steady" : "entered",
            enteredAt: now,
            previousBand: null,
        };
    }

    const { band: prevBand, enteredAt, transition: prevTransition } = previousState;
    const prevDurationMs = now - enteredAt;

    // Same band
    if (currentBand === prevBand) {
        // Keep "recovered" text visible for RECOVERY_DISPLAY_MS after returning to normal
        if (
            currentBand === "normal" &&
            prevTransition === "recovered" &&
            prevDurationMs < RECOVERY_DISPLAY_MS
        ) {
            return { transition: "recovered", enteredAt, previousBand: prevBand };
        }

        let transition: TransitionType;
        if (prevDurationMs >= PERSISTENT_THRESHOLD_MS) {
            transition = "persistent";
        } else if (prevDurationMs >= SUSTAINED_THRESHOLD_MS) {
            transition = "sustained";
        } else {
            transition = "steady";
        }
        return { transition, enteredAt, previousBand: prevBand };
    }

    // Band changed — check for brief (non-normal band held < 10 s)
    if (prevBand !== "normal" && prevDurationMs < BRIEF_THRESHOLD_MS) {
        return { transition: "brief", enteredAt: now, previousBand: prevBand };
    }

    // Returned to normal
    if (currentBand === "normal") {
        return { transition: "recovered", enteredAt: now, previousBand: prevBand };
    }

    // Escalated vs de-escalated within non-normal range
    const prevOrder = BAND_ORDER[prevBand];
    const currOrder = BAND_ORDER[currentBand];

    if (currOrder > prevOrder) {
        const transition: TransitionType = prevBand === "normal" ? "entered" : "escalated";
        return { transition, enteredAt: now, previousBand: prevBand };
    }

    return { transition: "deescalated", enteredAt: now, previousBand: prevBand };
}

// ---------------------------------------------------------------------------
// Direction (metric-aware threshold)
// ---------------------------------------------------------------------------

function computeDirection(recentValues: number[], threshold: number): Direction {
    if (recentValues.length < 2) return "stable";
    const first = recentValues[0];
    const last = recentValues[recentValues.length - 1];
    const diff = last - first;
    if (diff > threshold) return "rising";
    if (diff < -threshold) return "falling";
    return "stable";
}

// ---------------------------------------------------------------------------
// C. buildNarrative
// ---------------------------------------------------------------------------

/**
 * Returns a final, display-ready string from the phrase table.
 * Returns "" for metric types without narrative support (disk, network, generic).
 * No string interpolation. All output comes from enumerated phrase tables.
 */
export function buildNarrative(
    metricType: AnalysisMetricType,
    state: MetricTemporalState,
): string {
    if (!isNarrativeType(metricType)) return "";
    const table = PHRASE_TABLES[metricType];
    const { band, transition, direction } = state;
    return lookup(table, transition, band, direction);
}

// ---------------------------------------------------------------------------
// analyzeMetric
// ---------------------------------------------------------------------------

/**
 * Pure function. Derives a new MetricTemporalState from the metric ID,
 * current numeric value, prior state, and current timestamp.
 */
export function analyzeMetric(
    metricId: string,
    value: number,
    previousState: MetricTemporalState | null,
    now: number,
): MetricTemporalState {
    const type = detectMetricType(metricId);
    const thresholds = DEFAULT_THRESHOLDS[type];
    const dirThreshold = DIRECTION_THRESHOLDS[type];
    const currentBand = getSeverityBand(value, thresholds);

    const { transition, enteredAt, previousBand } = resolveTransition(
        previousState,
        currentBand,
        now,
    );

    const prevValues = previousState?.recentValues ?? [];
    const recentValues = [...prevValues, value].slice(-MAX_RECENT_VALUES);
    const direction = computeDirection(recentValues, dirThreshold);
    const durationMs = now - enteredAt;

    return { band: currentBand, previousBand, transition, direction, enteredAt, durationMs, recentValues };
}

// ---------------------------------------------------------------------------
// interpretMetric — primary public API
// ---------------------------------------------------------------------------

/**
 * Analyses a metric and returns both the updated temporal state and the
 * ready-to-display interpretation. text will be "" for unsupported types.
 */
export function interpretMetric(
    metricId: string,
    value: number,
    previousState: MetricTemporalState | null,
    now: number,
): {
    state: MetricTemporalState;
    text: string;
    severity: SeverityBand;
} {
    const state = analyzeMetric(metricId, value, previousState, now);
    const type = detectMetricType(metricId);
    const text = buildNarrative(type, state);
    return { state, text, severity: state.band };
}

// ---------------------------------------------------------------------------
// Telemetry snapshot selectors
// ---------------------------------------------------------------------------

import type { SystemMetric, SystemSnapshot, TelemetryCapability } from "../types/metrics";

export function getPrimaryTelemetryCards(snapshot: SystemSnapshot): SystemMetric[] {
    return snapshot.metrics.slice(0, 3);
}

export function getUnavailableCapabilities(snapshot: SystemSnapshot): TelemetryCapability[] {
    return snapshot.capabilities.filter((capability) => !capability.available);
}
