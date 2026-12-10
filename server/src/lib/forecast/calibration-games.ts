/**
 * Task 119 — the games behind `mantua_forecast_calibration`: one forecast
 * a game, seen from the home side.
 *
 * The ledger holds a row per analysis, so one game can appear many times
 * (a repeat analysis, the other team's side, another surface). Counted as
 * they are, a handful of games could fill a band. Here a game is its last
 * forecast logged before kickoff, and both the forecast and the result are
 * turned to the home team so a row's side cannot tilt a band. Shadow and
 * checkpoint rows are another model's and are left out (owner, 2026-12-10:
 * shadow results stay out of chat). A game is keyed by the ledger's
 * provider event id (one canonical event row per game). Pure.
 */
import { isScoreable, type ScoredRecord } from "./scoring.ts";
import { EVALUATION_SOURCES } from "./team-strength/shadow-report.ts";

/** One league's own rows: Mantua's estimator, not an evaluation model. */
export function ownRows(all: readonly ScoredRecord[], league: string): ScoredRecord[] {
  return all.filter((r) => !EVALUATION_SOURCES.has(r.source) && r.league === league);
}

const flip = (bps: number | null): number | null => (bps === null ? null : 10_000 - bps);

/** A settled row as the home team's forecast (outcome 0 is the home side). */
function homeView(r: ScoredRecord): ScoredRecord {
  if (r.outcomeIndex === 0) return r;
  return {
    ...r,
    outcomeIndex: 0,
    agentBps: 10_000 - r.agentBps,
    referenceBookBps: flip(r.referenceBookBps),
    referencePoolBps: flip(r.referencePoolBps),
    closingBps: flip(r.closingBps),
    outcome: r.outcome === null ? null : r.outcome === 1 ? 0 : 1,
  };
}

/**
 * @param rows one league's own rows (ownRows), optionally one model version's
 * @returns each settled game's last forecast before kickoff, home side
 */
export function settledGames(rows: readonly ScoredRecord[]): ScoredRecord[] {
  const latest = new Map<string, ScoredRecord>();
  for (const r of rows) {
    if (!isScoreable(r)) continue;
    const seen = latest.get(r.providerEventId);
    if (!seen || seen.createdAt < r.createdAt) latest.set(r.providerEventId, r);
  }
  return [...latest.values()].map(homeView);
}

/**
 * @param rows one league's own rows
 * @returns how many games have a forecast from before kickoff and no result yet
 */
export function pendingGames(rows: readonly ScoredRecord[]): number {
  const open = rows.filter((r) => r.outcome === null && !r.voided && !r.afterKickoff);
  return new Set(open.map((r) => r.providerEventId)).size;
}
