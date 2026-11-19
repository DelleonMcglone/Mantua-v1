/**
 * Task 006 — reading and writing the live calibration tables (migration
 * 0040). Forecasts go in one row at a time so a single game crossing
 * kickoff between the check and the insert is refused by the database on
 * its own, without losing the rest; a repeat of an existing (model,
 * version, game, decision) is ignored. Nothing here updates or deletes.
 */

import { notInArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { liveModelForecasts, liveModelOutcomes } from "../../db/schema/live-calibration.ts";
import type { LiveDecision, LiveForecastRow, StoredForecast, StoredOutcome } from "./live.ts";

export interface RecordResult {
  inserted: number;
  duplicates: number;
  refusedByDatabase: number;
}

/** @returns how many rows were inserted, were already there, or were refused by the database at kickoff */
export async function recordForecasts(
  db: DB,
  rows: readonly LiveForecastRow[],
): Promise<RecordResult> {
  const out: RecordResult = { inserted: 0, duplicates: 0, refusedByDatabase: 0 };
  for (const r of rows) {
    try {
      const res = await db
        .insert(liveModelForecasts)
        .values({
          model: r.model,
          modelVersion: r.modelVersion,
          gameId: r.gameId,
          season: r.season,
          decision: r.decision,
          pHomeWin: r.pHomeWin,
          kickoffAt: new Date(r.kickoffMs),
          inputs: r.inputs,
        })
        .onConflictDoNothing()
        .returning({ id: liveModelForecasts.id });
      if (res.length) out.inserted += 1;
      else out.duplicates += 1;
    } catch (e) {
      if (!String(e instanceof Error ? (e.cause ?? e.message) : e).includes("kickoff")) throw e;
      out.refusedByDatabase += 1;
    }
  }
  return out;
}

export interface OutcomeRow extends StoredOutcome {
  season: number;
  homeScore: number;
  awayScore: number;
}

/** Insert-only outcome rows; an existing game is left as it is. @returns rows inserted */
export async function recordOutcomes(db: DB, rows: readonly OutcomeRow[]): Promise<number> {
  if (!rows.length) return 0;
  const res = await db
    .insert(liveModelOutcomes)
    .values(
      rows.map((o) => ({
        gameId: o.gameId,
        season: o.season,
        kickoffAt: new Date(o.kickoffMs),
        homeScore: o.homeScore,
        awayScore: o.awayScore,
        homeWon: o.homeWon,
        closingHomeProb: o.closingHomeProb,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: liveModelOutcomes.gameId });
  return res.length;
}

/** Game ids with a forecast and no outcome row yet. */
export async function gamesAwaitingOutcome(db: DB): Promise<string[]> {
  const done = db.select({ id: liveModelOutcomes.gameId }).from(liveModelOutcomes);
  const rows = await db
    .selectDistinct({ id: liveModelForecasts.gameId })
    .from(liveModelForecasts)
    .where(notInArray(liveModelForecasts.gameId, done));
  return rows.map((r) => r.id);
}

/** Every live forecast, oldest first. */
export async function readForecasts(db: DB): Promise<StoredForecast[]> {
  const rows = await db
    .select()
    .from(liveModelForecasts)
    .orderBy(sql`${liveModelForecasts.recordedAt}`);
  return rows.map((r) => ({
    model: r.model,
    modelVersion: r.modelVersion,
    gameId: r.gameId,
    season: r.season,
    decision: r.decision as LiveDecision,
    pHomeWin: r.pHomeWin,
    kickoffMs: r.kickoffAt.getTime(),
    recordedMs: r.recordedAt.getTime(),
  }));
}

/** Every recorded outcome. */
export async function readOutcomes(db: DB): Promise<StoredOutcome[]> {
  const rows = await db.select().from(liveModelOutcomes);
  return rows.map((r) => ({
    gameId: r.gameId,
    kickoffMs: r.kickoffAt.getTime(),
    homeWon: r.homeWon === null ? null : r.homeWon === 1 ? 1 : 0,
    closingHomeProb: r.closingHomeProb,
  }));
}
