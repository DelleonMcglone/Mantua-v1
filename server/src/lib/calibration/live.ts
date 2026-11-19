/**
 * Task 006 — live forecasts, the pure part: which games are due for a
 * forecast now, the rows to record, and how stored forecasts meet their
 * outcomes when scored.
 *
 *   due        a decision time has passed and kickoff has not:
 *              kickoff − 24 h ≤ now < kickoff (report),
 *              kickoff − 1 h ≤ now < kickoff (inactives).
 *   recording  never at or after kickoff (also refused by the database,
 *              which stamps the time itself); one row per (model, version,
 *              game, decision); a second attempt is ignored, never merged.
 *   scoring    at read time, against the outcome row. Excluded and
 *              counted, never silently dropped: no outcome yet, ties,
 *              games whose kickoff moved by more than 15 minutes
 *              (rescheduled), and any row stamped at or after the game's
 *              actual kickoff. Live rows are scored apart from backtests.
 * Pure.
 */

import type { GameForecast } from "./scorecard-types.ts";
import { baseSegments } from "./segments.ts";

export type LiveDecision = "report" | "inactives";
export const DECISION_OFFSET_MS: Record<LiveDecision, number> = {
  report: 86_400_000,
  inactives: 3_600_000,
};
export const RESCHEDULE_TOLERANCE_MS = 15 * 60_000;

export interface ScheduledGame {
  gameId: string;
  season: number;
  kickoffMs: number;
}

/**
 * @param games unplayed games of the season
 * @param nowMs the clock
 * @returns one entry per (game, decision time) whose window is open now
 */
export function dueDecisions(
  games: readonly ScheduledGame[],
  nowMs: number,
): (ScheduledGame & { decision: LiveDecision })[] {
  return games.flatMap((g) =>
    (Object.keys(DECISION_OFFSET_MS) as LiveDecision[])
      .filter((d) => g.kickoffMs - DECISION_OFFSET_MS[d] <= nowMs && nowMs < g.kickoffMs)
      .map((decision) => ({ ...g, decision })),
  );
}

export interface LiveForecastRow {
  model: string;
  modelVersion: string;
  gameId: string;
  season: number;
  decision: LiveDecision;
  pHomeWin: number;
  kickoffMs: number;
  inputs: Record<string, unknown>;
}

/** Split rows into those still before kickoff and those refused (kickoff passed, or not a probability). 0 and 1 are kept: scoring clips and counts them. */
export function beforeKickoff(
  rows: readonly LiveForecastRow[],
  nowMs: number,
): { keep: LiveForecastRow[]; refused: number } {
  const keep = rows.filter(
    (r) => nowMs < r.kickoffMs && Number.isFinite(r.pHomeWin) && r.pHomeWin >= 0 && r.pHomeWin <= 1,
  );
  return { keep, refused: rows.length - keep.length };
}

export interface StoredForecast extends Omit<LiveForecastRow, "inputs"> {
  recordedMs: number;
}

export interface StoredOutcome {
  gameId: string;
  kickoffMs: number;
  homeWon: 0 | 1 | null;
  closingHomeProb: number | null;
}

export interface LiveGroup {
  model: string;
  modelVersion: string;
  decision: LiveDecision;
  rows: GameForecast[];
  excluded: { pending: number; tie: number; rescheduled: number; afterKickoff: number };
}

/** Group stored forecasts by (model, version, decision) and attach their outcomes. */
export function joinLive(
  forecasts: readonly StoredForecast[],
  outcomes: readonly StoredOutcome[],
  base: ReadonlyMap<number, number>,
): LiveGroup[] {
  const byGame = new Map(outcomes.map((o) => [o.gameId, o]));
  const groups = new Map<string, LiveGroup>();
  for (const f of forecasts) {
    const key = `${f.model}|${f.modelVersion}|${f.decision}`;
    const g = groups.get(key) ?? {
      model: f.model,
      modelVersion: f.modelVersion,
      decision: f.decision,
      rows: [],
      excluded: { pending: 0, tie: 0, rescheduled: 0, afterKickoff: 0 },
    };
    groups.set(key, g);
    const o = byGame.get(f.gameId);
    if (!o) g.excluded.pending += 1;
    else if (Math.abs(o.kickoffMs - f.kickoffMs) > RESCHEDULE_TOLERANCE_MS)
      g.excluded.rescheduled += 1;
    else if (f.recordedMs >= o.kickoffMs) g.excluded.afterKickoff += 1;
    else if (o.homeWon === null) g.excluded.tie += 1;
    else
      g.rows.push({
        gameId: f.gameId,
        season: f.season,
        kickoffMs: o.kickoffMs,
        p: f.pHomeWin,
        y: o.homeWon,
        pMarket: o.closingHomeProb,
        pBase: base.get(f.season) ?? null,
        segments: baseSegments(f.season, f.pHomeWin, o.closingHomeProb),
      });
  }
  return [...groups.values()];
}
