/**
 * Task 104 (roadmap P0.3 / P0.4) — forecast coverage: of the games that
 * resolved, how many the ledger actually has a view for, by kind. A
 * Brier score on the games the model happened to look at says nothing
 * about the games it did not; this is the denominator the scorecard was
 * missing. Pure: the resolved games come from the events table, the rows
 * from the calibration read.
 */

import type { ScoredRecord } from "./scoring.ts";
import {
  CHECKPOINT_SOURCE,
  EVALUATION_SOURCES,
  SHADOW_SOURCES,
} from "./team-strength/shadow-report.ts";

export const COVERAGE_VERSION = "2026-11-05.1";

export interface ResolvedGame {
  providerEventId: string;
  startsAt: Date;
}

export interface CoverageReport {
  version: string;
  /** Final NFL regular-season games in the report's window. */
  resolvedGames: number;
  /** Games with at least one legacy (non-evaluation) view logged before kickoff. */
  legacyPregameView: number;
  /** …of which at least one such view carried a sportsbook reference. */
  legacyPregameViewWithBook: number;
  shadowT24: number;
  shadowT1: number;
  checkpointT24: number;
  checkpointT1: number;
  /** Games with a shadow row and a legacy checkpoint row at the same checkpoint. */
  scheduledPairs: number;
  /** Games with any settled pregame row in the ledger. */
  settledInLedger: number;
  /** Resolved games with no ledger row of any kind. */
  noForecastAtAll: number;
  firstGameAt: string | null;
  lastGameAt: string | null;
}

type Checkpoint = "t24" | "t1";

interface GameViews {
  legacyPregame: boolean;
  legacyPregameBook: boolean;
  shadow: Set<Checkpoint>;
  checkpoint: Set<Checkpoint>;
  settled: boolean;
  any: boolean;
}

const checkpointOf = (r: ScoredRecord): Checkpoint | null =>
  r.checkpoint === "t24" || r.checkpoint === "t1" ? r.checkpoint : null;

function viewsByGame(ids: ReadonlySet<string>, records: readonly ScoredRecord[]) {
  const out = new Map<string, GameViews>();
  for (const r of records) {
    if (!ids.has(r.providerEventId)) continue;
    const v = out.get(r.providerEventId) ?? {
      legacyPregame: false,
      legacyPregameBook: false,
      shadow: new Set<Checkpoint>(),
      checkpoint: new Set<Checkpoint>(),
      settled: false,
      any: false,
    };
    v.any = true;
    const cp = checkpointOf(r);
    if (SHADOW_SOURCES.has(r.source)) {
      if (cp) v.shadow.add(cp);
    } else if (r.source === CHECKPOINT_SOURCE) {
      if (cp) v.checkpoint.add(cp);
    } else if (!EVALUATION_SOURCES.has(r.source) && !r.afterKickoff) {
      v.legacyPregame = true;
      if (r.referenceBookBps !== null) v.legacyPregameBook = true;
    }
    if (!r.afterKickoff && r.outcome !== null && !r.voided) v.settled = true;
    out.set(r.providerEventId, v);
  }
  return out;
}

export function coverageReport(
  games: readonly ResolvedGame[],
  records: readonly ScoredRecord[],
): CoverageReport {
  const ids = new Set(games.map((g) => g.providerEventId));
  const views = viewsByGame(ids, records);
  const count = (f: (v: GameViews) => boolean) =>
    [...ids].filter((id) => {
      const v = views.get(id);
      return v !== undefined && f(v);
    }).length;
  const times = games.map((g) => g.startsAt.getTime());
  return {
    version: COVERAGE_VERSION,
    resolvedGames: ids.size,
    legacyPregameView: count((v) => v.legacyPregame),
    legacyPregameViewWithBook: count((v) => v.legacyPregameBook),
    shadowT24: count((v) => v.shadow.has("t24")),
    shadowT1: count((v) => v.shadow.has("t1")),
    checkpointT24: count((v) => v.checkpoint.has("t24")),
    checkpointT1: count((v) => v.checkpoint.has("t1")),
    scheduledPairs: count(
      (v) =>
        (v.shadow.has("t1") && v.checkpoint.has("t1")) ||
        (v.shadow.has("t24") && v.checkpoint.has("t24")),
    ),
    settledInLedger: count((v) => v.settled),
    noForecastAtAll: ids.size - count(() => true),
    firstGameAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
    lastGameAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
  };
}
