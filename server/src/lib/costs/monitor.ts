/**
 * Task 016 — the fee schedule monitor. Every feed discovery re-reads each
 * followed market's published fee parameters (fee type, enabled flag,
 * rate, exponent, taker-only). When they differ from the schedule version
 * in force, a new version is created, valid from the time it was seen,
 * with the diff; it is used at once (flagged `detected`) and an alert
 * stays up until the owner acknowledges it. A fee waiver or promotion
 * (fees disabled) is a change like any other. Pure.
 */

import type { Alert } from "../alerts.ts";
import type { PublishedFees } from "../venue-data/model.ts";
import { FORMULA, scheduleAt, type FeeParams, type FeeVersion } from "./schedule.ts";

export interface FeeDiff {
  feeType: string;
  field: "takerRate" | "exponent" | "takerOnly" | "new fee type";
  from: number | boolean | null;
  to: number | boolean | string;
}

const complete = (
  f: PublishedFees,
): f is PublishedFees & { feeType: string; rate: number; exponent: number; takerOnly: boolean } =>
  f.feeType !== null && f.rate !== null && f.exponent !== null && f.takerOnly !== null;

/**
 * @param versions every known version of the venue
 * @param observed the fee parameters published by the markets just read
 * @param now unix ms
 * @param sourceUrl where the parameters were read
 * @returns null when nothing changed; else the new version and its diff
 */
export function detectChange(
  versions: readonly FeeVersion[],
  observed: readonly PublishedFees[],
  now: number,
  sourceUrl: string,
): { version: FeeVersion; diff: FeeDiff[] } | null {
  const current = scheduleAt(versions, now);
  const template = Object.values(current?.feeTypes ?? {}).find(
    (p): p is FeeParams => p !== undefined,
  );
  if (!current || !template) return null; // nothing reviewed to compare with: the alert is the missing schedule itself
  const byType = new Map<string, { rate: number; exponent: number; takerOnly: boolean }>();
  for (const f of observed) {
    if (!complete(f)) continue;
    // fees switched off for a market (a waiver) is a zero rate
    byType.set(f.feeType, {
      rate: f.enabled === false ? 0 : f.rate,
      exponent: f.exponent,
      takerOnly: f.takerOnly,
    });
  }
  const diff: FeeDiff[] = [];
  const feeTypes: Record<string, FeeParams> = {};
  for (const [k, p] of Object.entries(current.feeTypes)) if (p) feeTypes[k] = p;
  for (const [feeType, o] of byType) {
    const had = current.feeTypes[feeType];
    if (!had)
      diff.push({ feeType, field: "new fee type", from: null, to: `rate ${String(o.rate)}` });
    else {
      if (had.takerRate !== o.rate)
        diff.push({ feeType, field: "takerRate", from: had.takerRate, to: o.rate });
      if (had.exponent !== o.exponent)
        diff.push({ feeType, field: "exponent", from: had.exponent, to: o.exponent });
      if (had.takerOnly !== o.takerOnly)
        diff.push({ feeType, field: "takerOnly", from: had.takerOnly, to: o.takerOnly });
    }
    feeTypes[feeType] = {
      ...(had ?? template),
      formula: FORMULA,
      takerRate: o.rate,
      exponent: o.exponent,
      takerOnly: o.takerOnly,
    };
  }
  if (diff.length === 0) return null;
  return {
    diff,
    version: {
      ...current,
      version: Math.max(...versions.map((v) => v.version)) + 1,
      validFrom: now,
      retrievedAt: now,
      review: "detected",
      summary: `Detected from the venue's published fee parameters: ${diff.map((d) => `${d.feeType} ${d.field} ${String(d.from)} → ${String(d.to)}`).join("; ")}.`,
      sources: [
        { url: sourceUrl, says: "feeType, feesEnabled and feeSchedule of the followed markets" },
      ],
      feeTypes,
    },
  };
}

/**
 * The alert for versions awaiting review.
 * @param awaiting detected versions not yet acknowledged
 */
export function feeScheduleAlerts(
  awaiting: readonly { venue: string; version: number; diff: readonly FeeDiff[] }[],
): Alert[] {
  if (awaiting.length === 0) return [];
  const lines = awaiting.map(
    (a) =>
      `${a.venue} version ${String(a.version)}: ${a.diff.map((d) => `${d.feeType} ${d.field} ${String(d.from)} → ${String(d.to)}`).join("; ")}`,
  );
  return [
    {
      id: "fee-schedule-changed",
      severity: "warn",
      title: "Venue fee schedule changed: review",
      detail: `${lines.join(" | ")}. Costs already use the new version from the time it was seen.`,
      runbook: "docs/tasks/016-transaction-costs.md",
    },
  ];
}
