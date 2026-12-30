/**
 * The names of the games and markets a result is about, for the page. Some
 * results hold only ids (a simulated trade, a basket's legs), and the reader
 * has to see which game and side they are about to confirm. Never told to
 * the model: the schedule is not cleared for it.
 */
import { eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues, markets } from "../../db/schema/index.ts";

export interface NamedGame {
  providerEventId: string;
  marketId?: string;
  outcomeIndex?: number;
  homeTeam: string;
  awayTeam: string;
  league: string;
  startsAt: string;
}

/** More than any result needs to confirm something. */
const MAX_IDS = 60;
const MAX_VISITS = 4_000;
const MARKET_ID = /^0x[0-9a-f]{64}$/i;

/** @returns the game and market ids anywhere in the values */
export function idsIn(...values: readonly unknown[]): { games: string[]; markets: string[] } {
  const games = new Set<string>();
  const found = new Set<string>();
  const waiting: unknown[] = [...values];
  for (let n = 0; waiting.length > 0 && n < MAX_VISITS; n += 1) {
    const v = waiting.shift();
    if (v === null || typeof v !== "object") continue;
    for (const [key, x] of Object.entries(v)) {
      if (typeof x === "object") waiting.push(x);
      else if (typeof x !== "string") continue;
      else if (key === "providerEventId" && x.length <= 128) games.add(x);
      else if (key === "marketId" && MARKET_ID.test(x)) found.add(x);
    }
  }
  return { games: [...games].slice(0, MAX_IDS), markets: [...found].slice(0, MAX_IDS) };
}

/** @returns one entry per game, and one per market of a market id given */
export async function namesOf(db: DB, ...values: readonly unknown[]): Promise<NamedGame[]> {
  const ids = idsIn(...values);
  const game = {
    providerEventId: events.providerEventId,
    homeTeam: events.homeTeam,
    awayTeam: events.awayTeam,
    league: leagues.slug,
    startsAt: events.startsAt,
  };
  const [games, sides] = await Promise.all([
    ids.games.length === 0
      ? []
      : db
          .select(game)
          .from(events)
          .innerJoin(leagues, eq(events.leagueId, leagues.id))
          .where(inArray(events.providerEventId, ids.games)),
    ids.markets.length === 0
      ? []
      : db
          .select({ ...game, marketId: markets.marketId, outcomeIndex: markets.outcomeIndex })
          .from(markets)
          .innerJoin(events, eq(markets.eventId, events.id))
          .innerJoin(leagues, eq(events.leagueId, leagues.id))
          .where(inArray(markets.marketId, ids.markets)),
  ]);
  const seen = new Set<string>();
  return [
    ...sides,
    // The same id at two providers must not name two games.
    ...games.filter((g) => !seen.has(g.providerEventId) && seen.add(g.providerEventId)),
  ].map((g) => ({ ...g, startsAt: g.startsAt.toISOString() }));
}
