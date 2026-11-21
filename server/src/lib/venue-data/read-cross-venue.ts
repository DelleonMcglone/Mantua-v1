/**
 * Task 012 (D-164) — the cross-venue view of one game at `as_of`, read
 * from the store: the game's venue contracts (`getMarket`), the depth
 * within 2¢ of mid from each winner contract's last stored book, the
 * Task 001 consensus (`getConsensus`, pre-kickoff only) and the Task 008
 * synthesis as the live recorder stored it (`live_model_forecasts`, model
 * `synthesis`). Everything at or before `as_of`. Operator-only.
 */

import { and, desc, eq, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { liveModelForecasts } from "../../db/schema/live-calibration.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { getConsensus } from "../odds/read.ts";
import { makeBook } from "./book.ts";
import { crossVenue, depthWithin } from "./cross-venue.ts";
import type { BookLevel } from "./model.ts";
import { getMarket } from "./read.ts";
import { latestBook } from "./read-rows.ts";
import { level } from "./units.ts";

/** Depth band: 2¢ either side of mid. */
export const DEPTH_BAND = 0.02;

const levels = (rows: unknown): BookLevel[] =>
  (rows as [string, string][])
    .map(([p, s]) => level(p, s))
    .filter((l): l is BookLevel => l !== null);

/**
 * The cross-venue view.
 * @param db the Drizzle client
 * @param gameId Task 001's canonical game id
 * @param asOf unix ms
 * @returns the view, or null when the game is not on the schedule
 */
export async function getCrossVenue(db: DB, gameId: string, asOf: number) {
  const g = (
    await db.select().from(canonicalGames).where(eq(canonicalGames.gameId, gameId)).limit(1)
  ).at(0);
  if (!g) return null;
  const at = new Date(asOf);
  const market = await getMarket(db, gameId, asOf);
  const depth: Record<string, number> = {};
  for (const c of market.contracts) {
    const o = c.mapping.outcome;
    if (c.contract.marketKind !== "moneyline" || o?.kind !== "winner" || c.top?.mid == null)
      continue;
    const b = await latestBook(db, c.contract.contractId, at);
    if (b)
      depth[o.teamKey] = depthWithin(
        makeBook(levels(b.bids), levels(b.asks)),
        c.top.mid,
        DEPTH_BAND,
      );
  }
  const cons = await getConsensus(db, gameId, at);
  const synth = (
    await db
      .select()
      .from(liveModelForecasts)
      .where(
        and(
          eq(liveModelForecasts.model, "synthesis"),
          eq(liveModelForecasts.gameId, gameId),
          lte(liveModelForecasts.recordedAt, at),
        ),
      )
      .orderBy(desc(liveModelForecasts.recordedAt))
      .limit(1)
  ).at(0);
  return crossVenue({
    game: {
      gameId,
      homeTeamKey: g.homeTeamKey,
      awayTeamKey: g.awayTeamKey,
      kickoffMs: g.kickoffAt.getTime(),
    },
    asOf,
    contracts: market.contracts,
    depth,
    consensus: cons
      ? { pHome: Number(cons.homeProb), asOf: cons.asOf.getTime(), books: cons.bookCount }
      : null,
    synthesis: synth
      ? {
          pHome: synth.pHomeWin,
          recordedAt: synth.recordedAt.getTime(),
          decision: synth.decision,
          version: synth.modelVersion,
        }
      : null,
  });
}
