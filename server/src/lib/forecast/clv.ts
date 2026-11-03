/**
 * Task 083 (Phase 3) — signed closing-line value, side and timestamp
 * explicit, executable or not.
 *
 * For each settled pregame record with a forecast-time reference and a
 * closing reference: the SELECTED side is the one the model favours
 * against the market at forecast time (agent > reference → the record's
 * side; agent < reference → the other side; equal → no selection). CLV is
 * the closing probability of that side minus its forecast-time
 * probability, in bps: positive means the line moved toward the model.
 *
 * `executable` is true only when the forecast-time reference was a Mantua
 * pool price — the sportsbook line is a reference nobody could trade at.
 * Positive CLV is supporting evidence, never proof of profit. Pure.
 */

import type { ScoredRecord } from "./scoring.ts";

export interface ClvItem {
  providerEventId: string;
  eventStartsAt: Date;
  createdAt: Date;
  /** 0 = the record's own side, 1 = the other side. */
  selectedSide: "own" | "other";
  forecastTimeBps: number;
  closingBps: number;
  clvBps: number;
  executable: boolean;
  /** Did the selected side win? null when the game voided. */
  won: boolean | null;
}

export interface ClvSummary {
  n: number;
  meanClvBps: number | null;
  medianClvBps: number | null;
  sharePositive: number | null;
  /** Selected side's win rate, for the record. */
  winRate: number | null;
}

export interface ClvReport {
  all: ClvSummary;
  executable: ClvSummary;
  referenceOnly: ClvSummary;
  skipped: { noReference: number; noClosing: number; noSelection: number };
}

const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const median = (xs: readonly number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function clvItems(records: readonly ScoredRecord[]): {
  items: ClvItem[];
  skipped: ClvReport["skipped"];
} {
  const items: ClvItem[] = [];
  const skipped = { noReference: 0, noClosing: 0, noSelection: 0 };
  for (const r of records) {
    if (r.afterKickoff || (r.outcome === null && !r.voided)) continue;
    const pool = r.referencePoolBps;
    const ref = pool ?? r.referenceBookBps;
    if (ref === null) {
      skipped.noReference += 1;
      continue;
    }
    if (r.closingBps === null) {
      skipped.noClosing += 1;
      continue;
    }
    const dir = Math.sign(r.agentBps - ref);
    if (dir === 0) {
      skipped.noSelection += 1;
      continue;
    }
    const own = dir > 0;
    const forecastTimeBps = own ? ref : 10_000 - ref;
    const closingBps = own ? r.closingBps : 10_000 - r.closingBps;
    items.push({
      providerEventId: r.providerEventId,
      eventStartsAt: r.eventStartsAt,
      createdAt: r.createdAt,
      selectedSide: own ? "own" : "other",
      forecastTimeBps,
      closingBps,
      clvBps: closingBps - forecastTimeBps,
      executable: pool !== null,
      won: r.voided || r.outcome === null ? null : own ? r.outcome === 1 : r.outcome === 0,
    });
  }
  return { items, skipped };
}

function summarize(items: readonly ClvItem[]): ClvSummary {
  const clv = items.map((i) => i.clvBps);
  const decided = items.filter((i) => i.won !== null);
  return {
    n: items.length,
    meanClvBps: mean(clv) === null ? null : Math.round(mean(clv) as number),
    medianClvBps: median(clv),
    sharePositive: clv.length ? clv.filter((x) => x > 0).length / clv.length : null,
    winRate: decided.length ? decided.filter((i) => i.won).length / decided.length : null,
  };
}

export function clvReport(records: readonly ScoredRecord[]): ClvReport {
  const { items, skipped } = clvItems(records);
  return {
    all: summarize(items),
    executable: summarize(items.filter((i) => i.executable)),
    referenceOnly: summarize(items.filter((i) => !i.executable)),
    skipped,
  };
}
