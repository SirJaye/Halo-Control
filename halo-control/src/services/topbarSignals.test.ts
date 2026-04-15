import { describe, expect, it } from "vitest";
import { buildTopbarSignals } from "./topbarSignals";
import type { InterpretedMetric } from "./topbarSignals";

function metric(overrides: Partial<InterpretedMetric>): InterpretedMetric {
  return {
    metricId: "cpu-load",
    type: "cpu",
    state: {
      band: "high",
      previousBand: "elevated",
      transition: "entered",
      direction: "rising",
      enteredAt: 1_000,
      durationMs: 5_000,
      recentValues: [60, 72, 81],
    },
    text: "High load",
    severity: "high",
    timestamp: 1_000,
    ...overrides,
  };
}

describe("buildTopbarSignals", () => {
  it("returns CPU high only signal", () => {
    const signals = buildTopbarSignals([
      metric({
        metricId: "cpu-total",
        type: "cpu",
        text: "High load",
        severity: "high",
        state: {
          band: "high",
          previousBand: "elevated",
          transition: "entered",
          direction: "rising",
          enteredAt: 1_000,
          durationMs: 2_000,
          recentValues: [70, 80, 85],
        },
      }),
    ]);

    expect(signals).toHaveLength(1);
    expect(signals[0]?.metric).toBe("cpu");
    expect(signals[0]?.severity).toBe("high");
    expect(signals[0]?.message).toBe("High load");
  });

  it("merges CPU high + GPU high into High system load", () => {
    const signals = buildTopbarSignals([
      metric({
        metricId: "cpu-total",
        type: "cpu",
        text: "High load",
        severity: "high",
        state: {
          band: "high",
          previousBand: "high",
          transition: "sustained",
          direction: "stable",
          enteredAt: 1_000,
          durationMs: 45_000,
          recentValues: [80, 81, 80],
        },
        timestamp: 2_000,
      }),
      metric({
        metricId: "gpu-total",
        type: "gpu",
        text: "High GPU load",
        severity: "high",
        state: {
          band: "high",
          previousBand: "high",
          transition: "persistent",
          direction: "stable",
          enteredAt: 1_000,
          durationMs: 130_000,
          recentValues: [79, 80, 81],
        },
        timestamp: 3_000,
      }),
    ]);

    expect(signals).toHaveLength(1);
    expect(signals[0]?.message).toBe("High system load");
    expect(signals[0]?.severity).toBe("high");
  });

  it("suppresses CPU high when temperature high is active", () => {
    const signals = buildTopbarSignals([
      metric({
        metricId: "cpu-total",
        type: "cpu",
        text: "High load",
        severity: "high",
        state: {
          band: "high",
          previousBand: "elevated",
          transition: "entered",
          direction: "rising",
          enteredAt: 1_000,
          durationMs: 8_000,
          recentValues: [70, 80, 86],
        },
      }),
      metric({
        metricId: "cpu-temp",
        type: "temperature",
        text: "High temperature",
        severity: "high",
        state: {
          band: "high",
          previousBand: "elevated",
          transition: "entered",
          direction: "rising",
          enteredAt: 1_000,
          durationMs: 8_000,
          recentValues: [76, 82, 88],
        },
      }),
    ]);

    expect(signals).toHaveLength(1);
    expect(signals[0]?.metric).toBe("temperature");
    expect(signals[0]?.message).toBe("High temperature");
  });

  it("keeps recovery signal from critical temperature", () => {
    const signals = buildTopbarSignals([
      metric({
        metricId: "cpu-temp",
        type: "temperature",
        text: "Returned to normal",
        severity: "normal",
        state: {
          band: "normal",
          previousBand: "critical",
          transition: "recovered",
          direction: "falling",
          enteredAt: 10_000,
          durationMs: 1_000,
          recentValues: [97, 89, 79],
        },
      }),
    ]);

    expect(signals).toHaveLength(1);
    expect(signals[0]?.kind).toBe("recovered");
    expect(signals[0]?.message).toBe("Returned to normal");
    expect(signals[0]?.severity).toBe("normal");
  });

  it("returns no signals when all metrics are normal steady", () => {
    const signals = buildTopbarSignals([
      metric({
        metricId: "cpu-total",
        type: "cpu",
        text: "Stable",
        severity: "normal",
        state: {
          band: "normal",
          previousBand: "normal",
          transition: "steady",
          direction: "stable",
          enteredAt: 1_000,
          durationMs: 8_000,
          recentValues: [24, 24, 25],
        },
      }),
      metric({
        metricId: "gpu-total",
        type: "gpu",
        text: "Stable",
        severity: "normal",
        state: {
          band: "normal",
          previousBand: "normal",
          transition: "steady",
          direction: "stable",
          enteredAt: 1_000,
          durationMs: 8_000,
          recentValues: [18, 17, 18],
        },
      }),
      metric({
        metricId: "cpu-temp",
        type: "temperature",
        text: "Temperature stable",
        severity: "normal",
        state: {
          band: "normal",
          previousBand: "normal",
          transition: "steady",
          direction: "stable",
          enteredAt: 1_000,
          durationMs: 8_000,
          recentValues: [61, 61, 62],
        },
      }),
    ]);

    expect(signals).toHaveLength(0);
  });
});
