/**
 * Task 081 — settle market-less forecasts from the final score.
 *
 * Outcome rows are written when a Mantua market resolves, so a forecast
 * on a game with no minted market never settled: the November 1 slate sat
 * as twelve pending rows. The game's result is the ground truth either
 * way, so at read time a record with no outcome row takes it from the
 * canonical final (tie → voided), and its closing reference from the last
 * sportsbook observation before kickoff. Pure; the reader supplies the
 * finals and observations.
 */

import type { ScoredRecord } from "./scoring.ts";

export interface FinalScore {
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}

export interface ClosingLine {
  /** Home win probability, bps, from the last pre-kickoff observation. */
  homeImpliedBps: number;
}

export function outcomeFromFinal(
  outcomeIndex: number,
  final: FinalScore,
): { outcome: 0 | 1 | null; voided: boolean } {
  if (final.status !== "final" || final.homeScore === null || final.awayScore === null)
    return { outcome: null, voided: false };
  if (final.homeScore === final.awayScore) return { outcome: null, voided: true };
  const homeWon = final.homeScore > final.awayScore;
  return { outcome: (outcomeIndex === 0) === homeWon ? 1 : 0, voided: false };
}

/** Fill outcome and closing reference for records the market never settled. */
export function applyFinals(
  records: readonly ScoredRecord[],
  finals: ReadonlyMap<string, FinalScore>,
  closings: ReadonlyMap<string, ClosingLine> = new Map(),
): ScoredRecord[] {
  return records.map((r) => {
    const out = { ...r };
    if (r.outcome === null && !r.voided) {
      const f = finals.get(r.providerEventId);
      if (f) {
        const o = outcomeFromFinal(r.outcomeIndex, f);
        out.outcome = o.outcome;
        out.voided = o.voided;
      }
    }
    if (r.closingBps === null) {
      const c = closings.get(r.providerEventId);
      if (c) out.closingBps = r.outcomeIndex === 0 ? c.homeImpliedBps : 10_000 - c.homeImpliedBps;
    }
    return out;
  });
}
