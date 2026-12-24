/**
 * R2 — events and forecasts from stored records.
 *
 * Events: the canonical schedule (`canonical_games`: teams, week and
 * kickoff) with the stored market consensus as of then, turned into
 * outcome probabilities by Task 013's `outcomeProbs`. A game that has
 * started or has a final score, and a consensus that is missing, too old,
 * or made for another kickoff time, give an event with no probabilities
 * and the reason: it is then carried at its largest loss, never simulated.
 * A game not in the schedule gives no event.
 *
 * Forecasts: the current forecast in `model_serving_forecasts`, only for
 * the model and version the lifecycle log names as the slot's production
 * model, under the serving path's own rules (`lifecycle/serving-forecast.ts`).
 *
 * NOT AVAILABLE: no table stores the spread of a served forecast (its
 * refits), nor the evidence flag `eligibleProbability` requires. The
 * loader therefore says so (no samples, no evidence), and
 * `eligibleProbability` refuses it: an approved signal would still get no
 * stake until its forecasts are stored with their spread. Read-only.
 */

import { inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames, type CanonicalGameRow } from "../../db/schema/odds-games.ts";
import { outcomeProbs } from "../contract-spec/payout.ts";
import { CORRELATION_MODEL_LEAGUE } from "../exposure/correlation-model.ts";
import { currentForecast, KICKOFF_TOLERANCE_MS } from "../lifecycle/serving-forecast.ts";
import { readServingForecast } from "../lifecycle/serving-store.ts";
import { SLOT } from "../lifecycle/slot-read.ts";
import { readServing } from "../lifecycle/store.ts";
import { getConsensus } from "../odds/read.ts";
import { LINE_MAX_AGE_SECONDS } from "../schedule/market-plan.ts";
import type { SignalLoader } from "./request-types.ts";
import type { IntelEvent } from "./types.ts";

/** A consensus older than this is not used: the age the schedule's own markets stop using a line at. */
export const CONSENSUS_MAX_AGE_MS = LINE_MAX_AGE_SECONDS * 1000;

/** Whether the schedule holds a final score for a game, whatever its kickoff says. */
const isFinal = (g: CanonicalGameRow): boolean => g.homeScore !== null || g.awayScore !== null;

/** Whether a stored game has a final score. */
export async function hasFinalScore(db: DB, gameId: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(canonicalGames)
    .where(inArray(canonicalGames.gameId, [gameId]));
  return rows.some(isFinal);
}

async function eventOf(db: DB, g: CanonicalGameRow, asOf: number): Promise<IntelEvent> {
  const kickoffMs = g.kickoffAt.getTime();
  const post = g.seasonType === "POST";
  const base = {
    eventId: g.gameId,
    league: CORRELATION_MODEL_LEAGUE,
    home: g.homeTeamKey,
    away: g.awayTeamKey,
    // the label exposure gives the correlation model
    week: `${String(g.season)} week ${String(g.week)}`,
    // a playoff game cannot tie
    outcomes: post ? ["home", "away"] : ["home", "tie", "away"],
    kickoffMs,
  };
  const without = (unavailable: string): IntelEvent => ({
    ...base,
    probabilities: null,
    unavailable,
  });
  if (!post && g.seasonType !== "REG")
    return without("not a regular season or playoff game, so no tie rate is known");
  if (isFinal(g)) return without("the game has a final score");
  if (asOf >= kickoffMs) return without("the game has started");
  const c = await getConsensus(db, g.gameId, new Date(asOf));
  if (!c) return without("no market consensus is stored");
  if (asOf - c.asOf.getTime() > CONSENSUS_MAX_AGE_MS)
    return without("the stored market consensus is more than 36 hours old");
  if (Math.abs(c.kickoffAt.getTime() - kickoffMs) > KICKOFF_TOLERANCE_MS)
    return without("the stored market consensus was made for a different kickoff time");
  const pHome = Number(c.homeProb);
  if (!(pHome > 0 && pHome < 1)) return without("the stored market consensus is not a probability");
  const o = outcomeProbs(pHome, post ? "POST" : "REG");
  return { ...base, probabilities: post ? [o.homeWin, o.awayWin] : [o.homeWin, o.tie, o.awayWin] };
}

/**
 * @param db the Drizzle client
 * @param gameIds canonical game ids, in any order, repeats allowed
 * @param asOf unix ms
 * @returns one event for each game the schedule holds
 */
export async function storedEventsAt(
  db: DB,
  gameIds: readonly string[],
  asOf: number,
): Promise<IntelEvent[]> {
  const ids = [...new Set(gameIds)];
  if (ids.length === 0) return [];
  const rows = await db.select().from(canonicalGames).where(inArray(canonicalGames.gameId, ids));
  return Promise.all(rows.map((g) => eventOf(db, g, asOf)));
}

export type StoredForecast =
  | { ok: true; signal: string; version: string; pHome: number; asOf: number }
  | { ok: false; reason: string };

/**
 * The stored current forecast of a signal for a game, or why there is none.
 * @param db the Drizzle client
 * @param signal the signal's name on the eligibility list
 * @param gameId the canonical game id
 * @param asOf unix ms
 */
export async function storedForecastAt(
  db: DB,
  signal: string,
  gameId: string,
  asOf: number,
): Promise<StoredForecast> {
  const serving = await readServing(db, SLOT);
  if (typeof serving !== "object" || serving.model !== signal)
    return { ok: false, reason: `${signal} is not the model in production` };
  const g = (
    await db
      .select()
      .from(canonicalGames)
      .where(inArray(canonicalGames.gameId, [gameId]))
      .limit(1)
  ).at(0);
  if (!g?.espnEventId) return { ok: false, reason: "the game is not in the stored schedule" };
  const row = await readServingForecast(db, serving, g.espnEventId);
  const now = currentForecast(
    row,
    { status: isFinal(g) ? "final" : "scheduled", kickoffMs: g.kickoffAt.getTime() },
    asOf,
  );
  if (now.homeBps === null) return { ok: false, reason: now.reason };
  if (row?.gameId !== gameId) return { ok: false, reason: "its forecast is for another game" };
  if (row.computedMs > asOf) return { ok: false, reason: "its forecast is from after as_of" };
  return {
    ok: true,
    signal: serving.model,
    version: serving.version,
    pHome: row.pHomeWin,
    asOf: row.computedMs,
  };
}

/** The stored forecasts as `eligibleProbability` reads them. The spread and the evidence are not stored, and it says so. */
export const storedSignalLoader =
  (db: DB): SignalLoader =>
  async (signal, gameId, asOf) => {
    const f = await storedForecastAt(db, signal, gameId, asOf);
    if (!f.ok) return null;
    const { ok: _ok, ...stored } = f;
    return { source: "signal", ...stored, samples: [], evidence: false };
  };
