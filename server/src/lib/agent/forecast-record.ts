/**
 * Task 107 (D-143, roadmap P2.3) — an agent's forecast track record for the
 * public page: the owner's own ledger rows (the views the agent, the
 * analyst and the page formed), scored the way the calibration report
 * scores them, with the sample size, the sportsbook reference, the model
 * versions and sources behind the rows, every outcome including the
 * losses, and the sentences that say what the numbers cannot show. Pure.
 * It is a forecast record, not a trading record: realised P&L lives in the
 * chain-derived ledger and simulations in their own block.
 */

import {
  calibrationBins,
  isScoreable,
  referenceBpsOf,
  scoreRecords,
  type ScoredRecord,
} from "../forecast/scoring.ts";
import { minDetectableBrierDiff } from "../forecast/scorecard-format.ts";
import { uniqueViews } from "../forecast/slices.ts";
import { EVALUATION_SOURCES } from "../forecast/team-strength/shadow-report.ts";
import { forecastRecordLimitations } from "./forecast-record-limits.ts";
import type { ForecastTrackRecord } from "./forecast-record-types.ts";
import { lossBrier } from "../calibration/scores.ts";

export type { ForecastTrackRecord } from "./forecast-record-types.ts";
export { SMALL_SAMPLE } from "./forecast-record-limits.ts";

export const FORECAST_RECORD_VERSION = "2026-11-06.1";

/** Occurrences of each key, sorted by key. */
function tally(keys: readonly string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].sort(([a], [b]) => a.localeCompare(b));
}

function pairedDiff(scoreable: readonly ScoredRecord[]): { n: number; diff: number | null } {
  const paired = scoreable.filter((r) => referenceBpsOf(r) !== null);
  if (paired.length === 0) return { n: 0, diff: null };
  let sum = 0;
  for (const r of paired) {
    const y = r.outcome === 1 ? 1 : 0;
    const ref = (referenceBpsOf(r) as number) / 10_000;
    sum += lossBrier(r.agentBps / 10_000, y) - lossBrier(ref, y);
  }
  return { n: paired.length, diff: sum / paired.length };
}

/** The record over the owner's rows; evaluation rows are dropped here so callers cannot forget. */
export function forecastTrackRecord(all: readonly ScoredRecord[]): ForecastTrackRecord {
  const records = all.filter((r) => !EVALUATION_SOURCES.has(r.source));
  const views = uniqueViews(records);
  const scoreable = views.filter(isScoreable);
  const m = scoreRecords(views);
  const paired = pairedDiff(scoreable);
  const times = records.map((r) => r.createdAt.getTime());
  const pending = views.filter((r) => r.outcome === null && !r.voided).length;
  const voided = views.filter((r) => r.voided).length;
  const base: Omit<ForecastTrackRecord, "limitations"> = {
    version: FORECAST_RECORD_VERSION,
    sample: {
      records: records.length,
      views: views.length,
      scoreable: scoreable.length,
      pending,
      afterKickoff: views.filter((r) => r.afterKickoff).length,
      voided,
      firstAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
      latestAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    },
    quality: {
      n: m.agent.n,
      brier: m.agent.brier,
      logLoss: m.agent.logLoss,
      calibrationErrorBps: m.calibrationErrorBps,
      bins: calibrationBins(scoreable).filter((b) => b.count > 0),
    },
    reference: {
      n: m.reference.n,
      brier: m.reference.brier,
      logLoss: m.reference.logLoss,
      pairedBrierDiff: paired.diff,
      minDetectableDiff: minDetectableBrierDiff(paired.n),
    },
    outcomes: {
      won: scoreable.filter((r) => r.outcome === 1).length,
      lost: scoreable.filter((r) => r.outcome === 0).length,
      pending,
      voided,
    },
    provenance: {
      modelVersions: tally(views.map((r) => r.modelVersion)).map(([modelVersion, views]) => ({
        modelVersion,
        views,
      })),
      sources: tally(views.map((r) => r.source)).map(([source, views]) => ({ source, views })),
      actions: tally(records.map((r) => r.action)).map(([action, rows]) => ({ action, rows })),
    },
  };
  return { ...base, limitations: forecastRecordLimitations(base) };
}
