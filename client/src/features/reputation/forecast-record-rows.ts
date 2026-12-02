/**
 * Task 107 (D-143, roadmap P2.3) — the pure half of the forecast record on
 * the public page: label/value rows, the calibration bins and the
 * provenance lines, from the wire shape. No React, so every line the
 * public sees is unit-tested. A forecast record, not a trading record.
 */

import type { PublicForecastRecord } from "./reputation-types.ts";

const num = (x: number | null, digits = 4): string => (x === null ? "—" : x.toFixed(digits));
const pts = (bps: number | null): string => (bps === null ? "—" : `${(bps / 100).toFixed(1)} pts`);
const signed = (x: number | null, digits = 4): string =>
  x === null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(digits)}`;

export interface LabelValue {
  label: string;
  value: string;
  tone?: "up" | "down" | "flat";
}

/** The headline rows, in reading order. */
export function forecastRows(f: PublicForecastRecord): LabelValue[] {
  const diff = f.reference.pairedBrierDiff;
  const floor = f.reference.minDetectableDiff;
  const beyondNoise = diff !== null && floor !== null && Math.abs(diff) >= floor;
  return [
    { label: "Settled views", value: String(f.quality.n) },
    { label: "Pending", value: String(f.sample.pending) },
    {
      label: "Record",
      value: `${String(f.outcomes.won)}–${String(f.outcomes.lost)}${f.outcomes.voided > 0 ? ` (${String(f.outcomes.voided)} void)` : ""}`,
    },
    { label: "Brier (agent)", value: num(f.quality.brier) },
    { label: "Log loss (agent)", value: num(f.quality.logLoss) },
    { label: "Calibration error", value: pts(f.quality.calibrationErrorBps) },
    {
      label: `Brier vs sportsbook (n = ${String(f.reference.n)})`,
      value: diff === null ? "—" : `${signed(diff)} (agent − reference)`,
      tone: diff === null || !beyondNoise ? "flat" : diff < 0 ? "up" : "down",
    },
    {
      label: "Smallest gap an interval could clear",
      value: floor === null ? "— (n < 2)" : num(floor),
    },
  ];
}

/** Occupied calibration bins as table rows. */
export function binRows(f: PublicForecastRecord): {
  band: string;
  n: number;
  predicted: string;
  observed: string;
  gap: string;
}[] {
  return f.quality.bins.map((b) => {
    const gap =
      b.meanPredictedBps === null || b.hitRateBps === null
        ? "—"
        : `${(b.meanPredictedBps - b.hitRateBps) / 100 > 0 ? "+" : ""}${((b.meanPredictedBps - b.hitRateBps) / 100).toFixed(1)} pts`;
    return {
      band: `${String(b.fromBps / 100)}–${String(b.fromBps / 100 + 10)}%`,
      n: b.count,
      predicted: b.meanPredictedBps === null ? "—" : `${(b.meanPredictedBps / 100).toFixed(1)}%`,
      observed: b.hitRateBps === null ? "—" : `${(b.hitRateBps / 100).toFixed(1)}%`,
      gap,
    };
  });
}

/** Where the rows came from: model versions, sources, actions, each with counts. */
export function provenanceRows(f: PublicForecastRecord): LabelValue[] {
  const p = f.provenance;
  const list = (xs: { name: string; n: number }[]) =>
    xs.length === 0 ? "—" : xs.map((x) => `${x.name} (${String(x.n)})`).join(", ");
  return [
    {
      label: "Model versions",
      value: list(p.modelVersions.map((m) => ({ name: m.modelVersion, n: m.views }))),
    },
    { label: "Sources", value: list(p.sources.map((s) => ({ name: s.source, n: s.views }))) },
    { label: "Actions", value: list(p.actions.map((a) => ({ name: a.action, n: a.rows }))) },
    {
      label: "Ledger span",
      value:
        f.sample.firstAt && f.sample.latestAt
          ? `${f.sample.firstAt.slice(0, 10)} to ${f.sample.latestAt.slice(0, 10)}`
          : "—",
    },
  ];
}
