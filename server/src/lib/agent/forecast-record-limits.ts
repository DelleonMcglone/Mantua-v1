/**
 * Task 107 (D-143) — the sentences under an agent's forecast record that
 * say what its numbers cannot show. Generated from the record, never
 * hand-edited, so a thin sample or an excluded row is always named.
 */

import type { ForecastTrackRecord } from "./forecast-record-types.ts";

/** Below this many settled views, a Brier gap of a few thousandths is noise (D-135 power note). */
export const SMALL_SAMPLE = 120;

export function forecastRecordLimitations(r: Omit<ForecastTrackRecord, "limitations">): string[] {
  const out: string[] = [];
  if (r.sample.records === 0) {
    out.push("No forecasts on the ledger for this agent's owner yet.");
  } else if (r.quality.n < SMALL_SAMPLE) {
    const floor =
      r.reference.minDetectableDiff === null
        ? "."
        : ` (the smallest gap an interval could clear at this n is ${r.reference.minDetectableDiff.toFixed(4)}).`;
    out.push(
      `${String(r.quality.n)} settled views is fewer than ${String(SMALL_SAMPLE)}: a Brier difference of a few thousandths is not evidence here${floor}`,
    );
  }
  out.push(
    "The sportsbook reference is a line nobody could trade at; a gap against it is a candidate discrepancy, never an edge. Realised P&L lives in the chain-derived ledger below and simulations in their own block.",
  );
  if (r.sample.afterKickoff > 0) {
    const n = r.sample.afterKickoff;
    out.push(
      `${String(n)} row${n === 1 ? "" : "s"} logged at or after kickoff ${n === 1 ? "is" : "are"} excluded from every score.`,
    );
  }
  out.push(
    "Nothing is filtered by outcome: every settled view counts, won or lost. Shadow-model and checkpoint rows are evaluation rows and are not this agent's forecasts.",
  );
  return out;
}
