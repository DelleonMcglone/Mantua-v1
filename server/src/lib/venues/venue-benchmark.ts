/**
 * Task 101 (D-139, D-140, D-141) — the internal venue benchmark, pure.
 *
 * For each checkpoint (`t24`, `t1`) and each of Mantua's subjects — the
 * legacy model's latest pregame view, the shadow Elo row at that
 * checkpoint, and the sportsbook observation at that checkpoint — the
 * games that also carry a Polymarket quote at the same checkpoint and a
 * settled outcome are paired, and only COMPARISON statistics are reported:
 * the subject's own Brier and log loss, the paired per-game Brier
 * difference (subject − venue) with a bootstrap interval, the mean
 * absolute probability gap, and how often the two sides agree on the
 * favourite. No venue price or probability series leaves this module
 * (D-139 condition 2). Shapes: `venue-benchmark-types.ts`.
 */

import { homeViews } from "../forecast/home-gap.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";
import { bootstrap, scoreLine, SHADOW_SOURCES } from "../forecast/team-strength/shadow-report.ts";
import { POLYMARKET_TERMS_EFFECTIVE_DATE } from "./polymarket-match.ts";
import {
  CHECKPOINTS,
  DISCLOSURE,
  SUBJECTS,
  type BookCheckpointRow,
  type Checkpoint,
  type CheckpointBenchmark,
  type Comparison,
  type Subject,
  type VenueBenchmark,
  type VenueLedgerRow,
} from "./venue-benchmark-types.ts";
import { lossBrier } from "../calibration/scores.ts";

export * from "./venue-benchmark-types.ts";

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
const side = (bps: number): -1 | 0 | 1 => (bps > 5000 ? 1 : bps < 5000 ? -1 : 0);

/** Home-perspective bps per game for one subject at one checkpoint. */
function subjectViews(
  records: readonly ScoredRecord[],
  book: readonly BookCheckpointRow[],
  subject: Subject,
  checkpoint: Checkpoint,
): Map<string, number> {
  if (subject === "sportsbook") {
    return new Map(
      book.filter((b) => b.label === checkpoint).map((b) => [b.providerEventId, b.homeImpliedBps]),
    );
  }
  if (subject === "legacy") {
    return new Map(
      homeViews(records.filter((r) => !SHADOW_SOURCES.has(r.source))).map((v) => [
        v.providerEventId,
        v.agentHomeBps,
      ]),
    );
  }
  const best = new Map<string, ScoredRecord>();
  for (const r of records) {
    if (!SHADOW_SOURCES.has(r.source) || r.checkpoint !== checkpoint) continue;
    if (r.outcome === null || r.voided || r.afterKickoff) continue;
    const cur = best.get(r.providerEventId);
    if (!cur || r.createdAt > cur.createdAt) best.set(r.providerEventId, r);
  }
  return new Map(
    [...best].map(([id, r]) => [id, r.outcomeIndex === 0 ? r.agentBps : 10_000 - r.agentBps]),
  );
}

function compare(
  subject: Subject,
  views: ReadonlyMap<string, number>,
  venue: ReadonlyMap<string, number>,
  outcomes: ReadonlyMap<string, 0 | 1>,
): Comparison {
  const pairs: { s: number; v: number; y: 0 | 1 }[] = [];
  for (const [id, v] of venue) {
    const s = views.get(id);
    const y = outcomes.get(id);
    if (s !== undefined && y !== undefined) pairs.push({ s, v, y });
  }
  const line = scoreLine(pairs.map((p) => ({ p: p.s / 10_000, y: p.y })));
  const diffs = pairs.map((p) => lossBrier(p.s / 10_000, p.y) - lossBrier(p.v / 10_000, p.y));
  const picked = pairs.filter((p) => side(p.s) !== 0 && side(p.v) !== 0);
  return {
    subject,
    n: pairs.length,
    subjectBrier: line.brier,
    subjectLogLoss: line.logLoss,
    brierDiffVsVenue: mean(diffs),
    brierDiffCi95: bootstrap(diffs),
    meanAbsGapBps: mean(pairs.map((p) => Math.abs(p.s - p.v))),
    sameFavourite: mean(picked.map((p) => (side(p.s) === side(p.v) ? 1 : 0))),
  };
}

export function venueBenchmark(
  records: readonly ScoredRecord[],
  venueRows: readonly VenueLedgerRow[],
  bookRows: readonly BookCheckpointRow[],
  now: Date,
): VenueBenchmark {
  const outcomes = new Map<string, 0 | 1>(
    homeViews(records).map((v) => [v.providerEventId, v.homeWon]),
  );
  const live = venueRows.filter((r) => !r.quarantined);
  const byLabel: Record<string, number> = {};
  for (const r of venueRows) byLabel[r.label] = (byLabel[r.label] ?? 0) + 1;
  const checkpoints = CHECKPOINTS.map((checkpoint): CheckpointBenchmark => {
    const venue = new Map(
      live.filter((r) => r.label === checkpoint).map((r) => [r.providerEventId, r.homePriceBps]),
    );
    return {
      checkpoint,
      venueGames: venue.size,
      settled: [...venue.keys()].filter((id) => outcomes.has(id)).length,
      comparisons: SUBJECTS.map((s) =>
        compare(s, subjectViews(records, bookRows, s, checkpoint), venue, outcomes),
      ),
    };
  });
  return {
    venue: "polymarket",
    generatedAt: now.toISOString(),
    termsEffectiveDate: POLYMARKET_TERMS_EFFECTIVE_DATE,
    coverage: {
      rows: venueRows.length,
      games: new Set(venueRows.map((r) => r.providerEventId)).size,
      quarantinedRows: venueRows.length - live.length,
      byLabel,
    },
    checkpoints,
    disclosure: DISCLOSURE,
  };
}
