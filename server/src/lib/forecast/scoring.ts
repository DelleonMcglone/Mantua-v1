/**
 * Scoring the ledger, pure. A record is scoreable once its market settled
 * to a winner, it was logged before kickoff, and the market was not voided.
 * The agent only has an edge if it beats the reference price (the
 * de-vigged book line, else the pool price) on the same records, so every
 * score is computed for both. The scores, bins and calibration error are
 * the shared ones in lib/calibration (Task 006); this module only maps them
 * to the basis points the API reports.
 */

import { scoreSet, type Pair, type ScoreSet } from "../calibration/scores.ts";
import { calibrationErrors, reliabilityTable } from "../calibration/reliability.ts";

export { scoreSet, type ScoreSet };
export interface ScoredRecord {
  id: string;
  sessionId: string | null;
  marketId: string | null;
  providerEventId: string;
  league: string | null;
  eventStartsAt: Date;
  createdAt: Date;
  outcomeIndex: number;
  agentBps: number;
  referenceBookBps: number | null;
  referencePoolBps: number | null;
  /** The side's closing reference (book, else pool), from the outcome row —
   *  only when it was captured before kickoff; else from the last pre-kickoff
   *  sportsbook observation at read time (Task 089). */
  closingBps: number | null;
  /** Task 089 — the outcome row's closing reference was captured at or after
   *  kickoff and was dropped from scoring. */
  closingCapturedAfterKickoff: boolean;
  liquidityUsdc: number | null;
  confidence: string | null;
  source: string;
  action: string;
  modelVersion: string;
  afterKickoff: boolean;
  /** Task 087 — the shadow checkpoint (t24 / t1) when the row has one. */
  checkpoint: string | null;
  /** 1 won, 0 lost, null while open or when voided. */
  outcome: 0 | 1 | null;
  voided: boolean;
}

export interface CalibrationBin {
  /** Lower edge of the band in bps (0, 1000, … 9000). */
  fromBps: number;
  count: number;
  meanPredictedBps: number | null;
  hitRateBps: number | null;
}

export interface Metrics {
  n: number;
  agent: ScoreSet;
  reference: ScoreSet;
  /** Mean absolute gap between predicted and actual across bins, weighted by count. */
  calibrationErrorBps: number | null;
  bins: CalibrationBin[];
  closingLineValue: {
    n: number;
    towardAgent: number;
    awayFromAgent: number;
    /** Mean closing move in the agent's direction, bps (positive = the line came toward the agent). */
    meanMoveTowardAgentBps: number | null;
  };
}

export function referenceBpsOf(
  r: Pick<ScoredRecord, "referenceBookBps" | "referencePoolBps">,
): number | null {
  return r.referenceBookBps ?? r.referencePoolBps;
}

export function isScoreable(r: ScoredRecord): boolean {
  return r.outcome !== null && !r.voided && !r.afterKickoff;
}

const toPairs = (records: readonly ScoredRecord[]): Pair[] =>
  records.map((r) => ({ p: r.agentBps / 10_000, y: r.outcome === 1 ? 1 : 0 }));

/** Ten 10-point bins of the agent's probability, in bps (rounded for display). */
export function calibrationBins(records: readonly ScoredRecord[]): CalibrationBin[] {
  return reliabilityTable(toPairs(records)).map((b, i) => ({
    fromBps: i * 1000,
    count: b.n,
    meanPredictedBps: b.meanP === null ? null : Math.round(b.meanP * 10_000),
    hitRateBps: b.hitRate === null ? null : Math.round(b.hitRate * 10_000),
  }));
}

export function scoreRecords(input: readonly ScoredRecord[]): Metrics {
  const records = input.filter(isScoreable);
  const agent = scoreSet(records.map((r) => ({ p: r.agentBps / 10_000, y: r.outcome as 0 | 1 })));
  const withRef = records.filter((r) => referenceBpsOf(r) !== null);
  const reference = scoreSet(
    withRef.map((r) => ({ p: (referenceBpsOf(r) as number) / 10_000, y: r.outcome as 0 | 1 })),
  );
  const bins = calibrationBins(records);
  const ece = calibrationErrors(reliabilityTable(toPairs(records))).ece;
  const calibrationErrorBps = ece === null ? null : Math.round(ece * 10_000);
  let toward = 0;
  let away = 0;
  let moveSum = 0;
  let moveN = 0;
  for (const r of records) {
    const ref = referenceBpsOf(r);
    if (ref === null || r.closingBps === null) continue;
    const dir = Math.sign(r.agentBps - ref);
    const move = r.closingBps - ref;
    if (dir === 0 || move === 0) continue;
    moveN += 1;
    moveSum += move * dir;
    if (Math.sign(move) === dir) toward += 1;
    else away += 1;
  }
  return {
    n: records.length,
    agent,
    reference,
    calibrationErrorBps,
    bins,
    closingLineValue: {
      n: moveN,
      towardAgent: toward,
      awayFromAgent: away,
      meanMoveTowardAgentBps: moveN === 0 ? null : Math.round(moveSum / moveN),
    },
  };
}
