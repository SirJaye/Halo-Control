import { describe, it, expect } from "vitest";
import {
    getSeverityBand,
    analyzeMetric,
    interpretMetric,
    DEFAULT_THRESHOLDS,
    PHRASE_INVENTORY,
} from "./systemAnalysis";

// ---------------------------------------------------------------------------
// getSeverityBand
// ---------------------------------------------------------------------------

describe("getSeverityBand", () => {
    const t = DEFAULT_THRESHOLDS.cpu; // elevated=50, high=75, critical=90

    it("returns normal below elevated threshold", () => {
        expect(getSeverityBand(0, t)).toBe("normal");
        expect(getSeverityBand(49, t)).toBe("normal");
    });

    it("returns elevated at and above elevated threshold", () => {
        expect(getSeverityBand(50, t)).toBe("elevated");
        expect(getSeverityBand(74, t)).toBe("elevated");
    });

    it("returns high at and above high threshold", () => {
        expect(getSeverityBand(75, t)).toBe("high");
        expect(getSeverityBand(89, t)).toBe("high");
    });

    it("returns critical at and above critical threshold", () => {
        expect(getSeverityBand(90, t)).toBe("critical");
        expect(getSeverityBand(100, t)).toBe("critical");
    });
});

// ---------------------------------------------------------------------------
// Entry transitions (null previous state)
// ---------------------------------------------------------------------------

describe("entry transitions", () => {
    it("enters elevated band from null state", () => {
        const result = interpretMetric("cpu-usage", 55, null, 0);
        expect(result.state.transition).toBe("entered");
        expect(result.state.band).toBe("elevated");
        expect(result.text).toBe("Load elevated");
        expect(result.severity).toBe("elevated");
    });

    it("enters high band from null state", () => {
        const result = interpretMetric("cpu-usage", 80, null, 0);
        expect(result.state.transition).toBe("entered");
        expect(result.state.band).toBe("high");
        expect(result.text).toBe("High load");
    });

    it("enters critical band from null state", () => {
        const result = interpretMetric("cpu-usage", 95, null, 0);
        expect(result.state.transition).toBe("entered");
        expect(result.state.band).toBe("critical");
        expect(result.text).toBe("Near limit");
    });

    it("starts steady when first observation is normal", () => {
        const result = interpretMetric("cpu-usage", 20, null, 0);
        expect(result.state.transition).toBe("steady");
        expect(result.state.band).toBe("normal");
        expect(result.text).toBe("Stable");
    });
});

// ---------------------------------------------------------------------------
// Time-based persistence
// ---------------------------------------------------------------------------

describe("sustained / persistent", () => {
    it("is steady before 30 s", () => {
        const s0 = analyzeMetric("cpu-usage", 80, null, 0);
        const s1 = analyzeMetric("cpu-usage", 80, s0, 25_000);
        expect(s1.transition).toBe("steady");
    });

    it("becomes sustained at 30 s", () => {
        const s0 = analyzeMetric("cpu-usage", 80, null, 0);
        const s1 = analyzeMetric("cpu-usage", 80, s0, 35_000);
        expect(s1.transition).toBe("sustained");
        const { text } = interpretMetric("cpu-usage", 80, s0, 35_000);
        expect(text).toBe("Sustained high load");
    });

    it("becomes persistent at 2 min", () => {
        const s0 = analyzeMetric("cpu-usage", 80, null, 0);
        const s1 = analyzeMetric("cpu-usage", 80, s0, 125_000);
        expect(s1.transition).toBe("persistent");
        const { text } = interpretMetric("cpu-usage", 80, s0, 125_000);
        expect(text).toBe("High load persists");
    });

    it("memory: sustained elevated memory", () => {
        const s0 = analyzeMetric("memory-used", 65, null, 0);
        const s1 = analyzeMetric("memory-used", 65, s0, 35_000);
        expect(s1.transition).toBe("sustained");
        expect(s1.band).toBe("elevated");
        const { text } = interpretMetric("memory-used", 65, s0, 35_000);
        expect(text).toBe("Sustained memory pressure");
    });
});

// ---------------------------------------------------------------------------
// Escalation and de-escalation
// ---------------------------------------------------------------------------

describe("escalation", () => {
    it("escalates from elevated to high", () => {
        const s0 = analyzeMetric("cpu-usage", 55, null, 0);
        const result = interpretMetric("cpu-usage", 80, s0, 15_000);
        expect(result.state.transition).toBe("escalated");
        expect(result.state.band).toBe("high");
        expect(result.text).toBe("Load escalating");
    });

    it("escalates from elevated to critical", () => {
        const s0 = analyzeMetric("cpu-usage", 55, null, 0);
        const result = interpretMetric("cpu-usage", 95, s0, 15_000);
        expect(result.state.transition).toBe("escalated");
        expect(result.state.band).toBe("critical");
        expect(result.text).toBe("Approaching limit");
    });

    it("de-escalates from high to elevated", () => {
        const s0 = analyzeMetric("cpu-usage", 80, null, 0);
        const result = interpretMetric("cpu-usage", 60, s0, 15_000);
        expect(result.state.transition).toBe("deescalated");
        expect(result.state.band).toBe("elevated");
        expect(result.text).toBe("Load easing");
    });
});

// ---------------------------------------------------------------------------
// Brief spike
// ---------------------------------------------------------------------------

describe("brief spike", () => {
    it("detects brief non-normal band (< 10 s)", () => {
        const s0 = analyzeMetric("cpu-usage", 95, null, 0);
        const result = interpretMetric("cpu-usage", 20, s0, 5_000);
        expect(result.state.transition).toBe("brief");
        expect(result.text).toBe("Brief spike");
    });

    it("is NOT brief when non-normal band lasted >= 10 s", () => {
        const s0 = analyzeMetric("cpu-usage", 95, null, 0);
        const result = interpretMetric("cpu-usage", 20, s0, 12_000);
        expect(result.state.transition).toBe("recovered");
    });

    it("detects brief GPU spike", () => {
        const s0 = analyzeMetric("gpu-usage", 95, null, 0);
        const result = interpretMetric("gpu-usage", 10, s0, 5_000);
        expect(result.text).toBe("Brief GPU spike");
    });
});

// ---------------------------------------------------------------------------
// Recovery and display window
// ---------------------------------------------------------------------------

describe("recovery", () => {
    it("transitions to recovered when returning to normal", () => {
        const s0 = analyzeMetric("cpu-usage", 95, null, 0);
        const result = interpretMetric("cpu-usage", 20, s0, 12_000);
        expect(result.state.transition).toBe("recovered");
        expect(result.text).toBe("Returned to normal");
    });

    it("keeps recovered text within the 20 s display window", () => {
        const s0 = analyzeMetric("cpu-usage", 95, null, 0);
        const s1 = analyzeMetric("cpu-usage", 20, s0, 12_000);
        // 8 s after recovery — still within 20 s window
        const s2 = analyzeMetric("cpu-usage", 20, s1, 20_000);
        expect(s2.transition).toBe("recovered");
        const { text } = interpretMetric("cpu-usage", 20, s1, 20_000);
        expect(text).toBe("Returned to normal");
    });

    it("drops to quiet steady after recovery window expires", () => {
        const s0 = analyzeMetric("cpu-usage", 95, null, 0);
        const s1 = analyzeMetric("cpu-usage", 20, s0, 12_000);
        // 25 s after recovery — beyond 20 s window (s1.enteredAt = 12000, now = 37000, delta = 25000 > 20000)
        const result = interpretMetric("cpu-usage", 20, s1, 37_000);
        expect(result.state.transition).toBe("steady");
        expect(result.state.band).toBe("normal");
        // text is direction-aware; confirm recovery phrase is no longer shown
        expect(result.text).not.toBe("Returned to normal");
    });

    it("temperature recovery uses shared recovered phrase", () => {
        const s0 = analyzeMetric("cpu-temperature", 95, null, 0);
        const result = interpretMetric("cpu-temperature", 50, s0, 12_000);
        expect(result.text).toBe("Returned to normal");
    });
});

// ---------------------------------------------------------------------------
// Unsupported narrative types (disk / network / generic)
// ---------------------------------------------------------------------------

describe("unsupported narrative types", () => {
    it("disk metric returns empty text", () => {
        const result = interpretMetric("disk-read-throughput", 80, null, 0);
        expect(result.text).toBe("");
    });

    it("network metric returns empty text", () => {
        const result = interpretMetric("network-receive-throughput", 70, null, 0);
        expect(result.text).toBe("");
    });

    it("unknown metric ID returns empty text", () => {
        const result = interpretMetric("uptime-seconds", 9999, null, 0);
        expect(result.text).toBe("");
    });

    it("severity is still computed for unsupported types", () => {
        const result = interpretMetric("disk-read-throughput", 95, null, 0);
        // disk critical threshold = 90, value 95 → critical
        expect(result.severity).toBe("critical");
        expect(result.text).toBe("");
    });
});

// ---------------------------------------------------------------------------
// Direction
// ---------------------------------------------------------------------------

describe("direction", () => {
    it("is stable with insufficient data", () => {
        const result = analyzeMetric("cpu-usage", 30, null, 0);
        expect(result.direction).toBe("stable");
    });

    it("detects rising CPU load (threshold = 8)", () => {
        let state = analyzeMetric("cpu-usage", 20, null, 0);
        state = analyzeMetric("cpu-usage", 30, state, 5_000);
        // diff = 30 - 20 = 10 > 8 → rising
        expect(state.direction).toBe("rising");
    });

    it("detects falling memory (threshold = 3)", () => {
        let state = analyzeMetric("memory-used", 75, null, 0);
        state = analyzeMetric("memory-used", 71, state, 5_000);
        // diff = 71 - 75 = -4 < -3 → falling
        expect(state.direction).toBe("falling");
    });

    it("renders direction-aware phrase in normal band", () => {
        let state = analyzeMetric("cpu-usage", 20, null, 0);
        state = analyzeMetric("cpu-usage", 35, state, 5_000);
        const { text } = interpretMetric("cpu-usage", 35, state, 10_000);
        // 35 still normal, rising → "Load rising"
        expect(text).toBe("Load rising");
    });
});

// ---------------------------------------------------------------------------
// Phrase coverage — spot-check each supported type
// ---------------------------------------------------------------------------

describe("phrase coverage", () => {
    it("memory: enters elevated", () => {
        const { text } = interpretMetric("memory-used", 65, null, 0);
        expect(text).toBe("Memory pressure rising");
    });

    it("memory: enters critical", () => {
        const { text } = interpretMetric("memory-used", 96, null, 0);
        expect(text).toBe("Near capacity");
    });

    it("gpu: enters high", () => {
        const { text } = interpretMetric("gpu-usage", 80, null, 0);
        expect(text).toBe("High GPU load");
    });

    it("gpu: idle in normal band", () => {
        const { text } = interpretMetric("gpu-usage", 10, null, 0);
        expect(text).toBe("Stable");
    });

    it("temperature: enters elevated", () => {
        const { text } = interpretMetric("cpu-temperature", 70, null, 0);
        expect(text).toBe("Temperature elevated");
    });

    it("temperature: brief spike", () => {
        const s0 = analyzeMetric("cpu-temperature", 90, null, 0);
        const { text } = interpretMetric("cpu-temperature", 50, s0, 5_000);
        expect(text).toBe("Brief temperature spike");
    });

    it("cpu: escalates from elevated to high", () => {
        const s0 = analyzeMetric("cpu-usage", 55, null, 0);
        const { text } = interpretMetric("cpu-usage", 80, s0, 15_000);
        expect(text).toBe("Load escalating");
    });

    it("cpu: escalates to critical", () => {
        const s0 = analyzeMetric("cpu-usage", 55, null, 0);
        const { text } = interpretMetric("cpu-usage", 95, s0, 15_000);
        expect(text).toBe("Approaching limit");
    });
});

// ---------------------------------------------------------------------------
// Phrase inventory — exact snapshot lock
// ---------------------------------------------------------------------------
// This test is the vocabulary freeze. It will fail if any phrase is added,
// removed, or changed. Update the expected object deliberately and consciously.
// ---------------------------------------------------------------------------

describe("phrase inventory snapshot", () => {
    it("cpu phrases match exact inventory", () => {
        expect(PHRASE_INVENTORY.cpu).toStrictEqual({
            "entered:elevated": "Load elevated",
            "entered:high": "High load",
            "entered:critical": "Near limit",
            "sustained:elevated": "Sustained elevated load",
            "sustained:high": "Sustained high load",
            "sustained:critical": "Sustained near limit",
            "persistent:elevated": "Elevated load persists",
            "persistent:high": "High load persists",
            "persistent:critical": "Near limit persists",
            "escalated:high": "Load escalating",
            "escalated:critical": "Approaching limit",
            "deescalated:elevated": "Load easing",
            "recovered": "Returned to normal",
            "brief": "Brief spike",
            "steady:normal:rising": "Load rising",
            "steady:normal:falling": "Load falling",
            "steady:normal": "Stable",
            "steady:elevated:rising": "Load rising",
            "steady:elevated:falling": "Load easing",
            "steady:elevated": "Load elevated",
            "steady:high:rising": "Load rising",
            "steady:high:falling": "Load easing",
            "steady:high": "High load",
            "steady:critical:rising": "Load rising",
            "steady:critical:falling": "Load easing",
            "steady:critical": "Near limit",
        });
    });

    it("memory phrases match exact inventory", () => {
        expect(PHRASE_INVENTORY.memory).toStrictEqual({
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
        });
    });

    it("gpu phrases match exact inventory", () => {
        expect(PHRASE_INVENTORY.gpu).toStrictEqual({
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
        });
    });

    it("temperature phrases match exact inventory", () => {
        expect(PHRASE_INVENTORY.temperature).toStrictEqual({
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
        });
    });

    it("inventory contains exactly 4 metric types", () => {
        expect(Object.keys(PHRASE_INVENTORY)).toStrictEqual(["cpu", "memory", "gpu", "temperature"]);
    });

    it("each metric type contains exactly 26 phrase entries", () => {
        for (const type of Object.keys(PHRASE_INVENTORY) as Array<keyof typeof PHRASE_INVENTORY>) {
            expect(
                Object.keys(PHRASE_INVENTORY[type]).length,
                `${type} should have 26 entries`,
            ).toBe(26);
        }
    });
});

// ---------------------------------------------------------------------------
// Vocabulary guard — banned words and word-count cap
// ---------------------------------------------------------------------------

describe("vocabulary guard", () => {
    const BANNED_WORDS = [
        "currently",
        "appears",
        "seems",
        "may",
        "is experiencing",
        "within expected parameters",
        "please",
        "note that",
        "detected",
    ];
    const MAX_WORDS = 5;

    function allPhrases(): Array<{ type: string; key: string; phrase: string }> {
        const result: Array<{ type: string; key: string; phrase: string }> = [];
        for (const [type, table] of Object.entries(PHRASE_INVENTORY)) {
            for (const [key, phrase] of Object.entries(table)) {
                result.push({ type, key, phrase });
            }
        }
        return result;
    }

    it("no phrase contains banned wording", () => {
        const violations: string[] = [];
        for (const { type, key, phrase } of allPhrases()) {
            for (const banned of BANNED_WORDS) {
                if (phrase.toLowerCase().includes(banned.toLowerCase())) {
                    violations.push(`[${type}] "${key}" → "${phrase}" contains banned: "${banned}"`);
                }
            }
        }
        expect(violations, violations.join("\n")).toHaveLength(0);
    });

    it(`no phrase exceeds ${MAX_WORDS} words`, () => {
        const violations: string[] = [];
        for (const { type, key, phrase } of allPhrases()) {
            const wordCount = phrase.trim().split(/\s+/).length;
            if (wordCount > MAX_WORDS) {
                violations.push(`[${type}] "${key}" → "${phrase}" (${wordCount} words)`);
            }
        }
        expect(violations, violations.join("\n")).toHaveLength(0);
    });

    it("all phrases are non-empty strings", () => {
        for (const { type, key, phrase } of allPhrases()) {
            expect(phrase, `[${type}] "${key}" should not be empty`).toBeTruthy();
            expect(typeof phrase, `[${type}] "${key}" should be a string`).toBe("string");
        }
    });

    it("all phrases start with a capital letter", () => {
        const violations: string[] = [];
        for (const { type, key, phrase } of allPhrases()) {
            if (phrase.charCodeAt(0) < 65 || phrase.charCodeAt(0) > 90) {
                violations.push(`[${type}] "${key}" → "${phrase}"`);
            }
        }
        expect(violations, violations.join("\n")).toHaveLength(0);
    });
});

// ---------------------------------------------------------------------------
// Uniqueness audit — intentional vs accidental duplicates
// ---------------------------------------------------------------------------

describe("uniqueness audit", () => {
    // Phrases intentionally shared across metric types.
    const CROSS_TYPE_INTENTIONAL: ReadonlySet<string> = new Set([
        "Returned to normal", // all 4 types: recovered
        "Stable",             // cpu + memory: steady:normal
    ]);

    // Phrases intentionally reused within a single metric type's table.
    const INTRA_TYPE_INTENTIONAL: ReadonlySet<string> = new Set([
        "Load rising",
        "Load easing",
        "High load",
        "Near limit",
        "Load elevated",
        "GPU load rising",
        "GPU load easing",
        "GPU load elevated",
        "High GPU load",
        "GPU near limit",
        "Memory pressure increasing",
        "Memory pressure easing",
        "Temperature rising",
        "Temperature falling",
        "Temperature easing",
        "Temperature elevated",
        "High temperature",
        "Near thermal limit",
        "High memory pressure",
        "Near capacity",
    ]);

    function allPhrases(): Array<{ type: string; key: string; phrase: string }> {
        const result: Array<{ type: string; key: string; phrase: string }> = [];
        for (const [type, table] of Object.entries(PHRASE_INVENTORY)) {
            for (const [key, phrase] of Object.entries(table)) {
                result.push({ type, key, phrase });
            }
        }
        return result;
    }

    it("cross-type duplicates are all intentionally declared", () => {
        const byPhrase = new Map<string, Set<string>>();
        for (const { type, phrase } of allPhrases()) {
            if (!byPhrase.has(phrase)) byPhrase.set(phrase, new Set());
            byPhrase.get(phrase)!.add(type);
        }
        const violations: string[] = [];
        for (const [phrase, types] of byPhrase) {
            if (types.size > 1 && !CROSS_TYPE_INTENTIONAL.has(phrase)) {
                violations.push(`"${phrase}" used in: ${[...types].join(", ")}`);
            }
        }
        expect(violations, `Undeclared cross-type duplicates:\n${violations.join("\n")}`).toHaveLength(0);
    });

    it("intra-type duplicates are all intentionally declared", () => {
        const violations: string[] = [];
        for (const [type, table] of Object.entries(PHRASE_INVENTORY)) {
            const counts = new Map<string, number>();
            for (const phrase of Object.values(table)) {
                counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
            }
            for (const [phrase, count] of counts) {
                if (count > 1 && !INTRA_TYPE_INTENTIONAL.has(phrase)) {
                    violations.push(`[${type}] "${phrase}" appears ${count} times`);
                }
            }
        }
        expect(violations, `Undeclared intra-type duplicates:\n${violations.join("\n")}`).toHaveLength(0);
    });

    it("total phrase count across all types is 104 (4 × 26)", () => {
        const total = Object.values(PHRASE_INVENTORY).reduce(
            (sum, table) => sum + Object.keys(table).length,
            0,
        );
        expect(total).toBe(104);
    });
});

// ---------------------------------------------------------------------------
// Telemetry snapshot selectors
// ---------------------------------------------------------------------------

import type { SystemSnapshot } from "../types/metrics";
import { getPrimaryTelemetryCards, getUnavailableCapabilities } from "./systemAnalysis";

const selectorSnapshot: SystemSnapshot = {
    collectedAt: new Date().toISOString(),
    mode: "browser",
    metrics: [
        { id: "a", label: "A", value: "1", status: "stable", source: "browser", updatedAt: new Date().toISOString() },
        { id: "b", label: "B", value: "2", status: "stable", source: "browser", updatedAt: new Date().toISOString() },
        { id: "c", label: "C", value: "3", status: "stable", source: "browser", updatedAt: new Date().toISOString() },
        { id: "d", label: "D", value: "4", status: "stable", source: "browser", updatedAt: new Date().toISOString() },
    ],
    capabilities: [
        { id: "cpu", label: "CPU", available: true, source: "browser" },
        { id: "gpu", label: "GPU", available: false, source: "browser", reason: "Sandboxed browser environment" },
        { id: "disk", label: "Disk", available: false, source: "browser", reason: "Sandboxed browser environment" },
    ],
    confidence: { level: "low", score: 48, summary: "Limited telemetry (sandboxed environment)" },
    host: { environment: "browser", label: "Local Browser" },
};

describe("getPrimaryTelemetryCards", () => {
    it("returns first 3 metrics", () => {
        const cards = getPrimaryTelemetryCards(selectorSnapshot);
        expect(cards).toHaveLength(3);
        expect(cards[0].id).toBe("a");
        expect(cards[2].id).toBe("c");
    });

    it("returns all metrics when fewer than 3 exist", () => {
        const small: SystemSnapshot = { ...selectorSnapshot, metrics: selectorSnapshot.metrics.slice(0, 2) };
        expect(getPrimaryTelemetryCards(small)).toHaveLength(2);
    });
});

describe("getUnavailableCapabilities", () => {
    it("returns capabilities where available is false", () => {
        const unavail = getUnavailableCapabilities(selectorSnapshot);
        expect(unavail).toHaveLength(2);
        expect(unavail.map((c) => c.id)).toContain("gpu");
        expect(unavail.map((c) => c.id)).toContain("disk");
    });

    it("returns empty array when all capabilities are available", () => {
        const allAvailable: SystemSnapshot = {
            ...selectorSnapshot,
            capabilities: selectorSnapshot.capabilities.map((c) => ({ ...c, available: true })),
        };
        expect(getUnavailableCapabilities(allAvailable)).toHaveLength(0);
    });
});
