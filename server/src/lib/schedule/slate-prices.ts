/**
 * Live prices on a schedule league's games (D-183, phase 4).
 *
 * A game that has open markets gets each market's own pool price, the way
 * the NFL slate gets its live odds, so the same page parts can show and
 * trade it. A game with no market is returned untouched: no price, no
 * probability, and the page keeps its "market pending" state.
 *
 * - Two markets: the home pool's price, and the away price as its
 *   complement, exactly as the NFL board shows them.
 * - Three markets (soccer): each of home, away and Draw from its own pool.
 *   If any of the three cannot be read the game shows no price at all, so
 *   a partial set is never presented as the market.
 * - A game that is over, called off or not in the list of games with
 *   markets costs no chain read.
 *
 * Fail open, as live-odds.ts does: a read that fails leaves the game
 * without a price. Nothing here is ever a default or a guess.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues, markets } from "../../db/schema/index.ts";
import type { PublicEvent, PublicSlate } from "../sports/public-slate.ts";
import { DRAW_OUTCOME_INDEX } from "./market-plan.ts";
import { SCHEDULE_PROVIDER } from "./market-resolution.ts";

/** Reads one market's pool price in bps; null when there is no pool. */
export type PriceReader = (providerEventId: string, outcomeIndex: number) => Promise<number | null>;

const PRICED_STATUSES = new Set(["scheduled", "in_progress"]);

/** Which outcomes have a created market, per game. */
export async function readMarketOutcomes(
  db: DB,
  providerEventIds: readonly string[],
  chainId: number,
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (providerEventIds.length === 0) return out;
  const rows = await db
    .select({ providerEventId: events.providerEventId, outcomeIndex: markets.outcomeIndex })
    .from(markets)
    .innerJoin(events, eq(markets.eventId, events.id))
    .where(
      and(
        eq(markets.chainId, chainId),
        eq(markets.marketType, "moneyline"),
        eq(events.provider, SCHEDULE_PROVIDER),
        // D-189: a market whose seed is not confirmed is not listed: the
        // game keeps its "market pending" state until it is funded.
        isNotNull(markets.fundedAt),
        inArray(events.providerEventId, [...providerEventIds]),
      ),
    );
  for (const r of rows) {
    const list = out.get(r.providerEventId);
    if (list) list.push(r.outcomeIndex);
    else out.set(r.providerEventId, [r.outcomeIndex]);
  }
  return out;
}

/**
 * The schedule leagues that have at least one market on the chain: the
 * ones Discover lists (D-183). None while no market has ever been
 * created, so a league that is facts only costs one empty query.
 */
export async function readMarketLeagues(db: DB, chainId: number): Promise<string[]> {
  const rows = await db
    .selectDistinct({ league: leagues.slug })
    .from(markets)
    .innerJoin(events, eq(markets.eventId, events.id))
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(markets.chainId, chainId),
        eq(markets.marketType, "moneyline"),
        eq(events.provider, SCHEDULE_PROVIDER),
        // D-189: a market whose seed is not confirmed is not listed: the
        // game keeps its "market pending" state until it is funded.
        isNotNull(markets.fundedAt),
      ),
    );
  return rows.map((r) => r.league);
}

/** Only the games that have a market: Discover lists markets, not schedules. */
export function withMarketsOnly(
  slate: PublicSlate,
  outcomesByGame: ReadonlyMap<string, readonly number[]>,
): PublicSlate {
  return {
    ...slate,
    events: slate.events.filter((e) => {
      const o = outcomesByGame.get(e.providerEventId);
      return o !== undefined && o.includes(0) && o.includes(1);
    }),
  };
}

async function priced(
  event: PublicEvent,
  outcomes: readonly number[],
  read: PriceReader,
): Promise<PublicEvent> {
  if (!outcomes.includes(0) || !outcomes.includes(1)) return event;
  try {
    if (outcomes.includes(DRAW_OUTCOME_INDEX)) {
      const [homeBps, awayBps, drawBps] = await Promise.all([
        read(event.providerEventId, 0),
        read(event.providerEventId, 1),
        read(event.providerEventId, DRAW_OUTCOME_INDEX),
      ]);
      if (homeBps === null || awayBps === null || drawBps === null) return event;
      return {
        ...event,
        homeWinProbabilityBps: homeBps,
        liveOdds: true,
        marketPrices: { homeBps, awayBps, drawBps },
      };
    }
    const homeBps = await read(event.providerEventId, 0);
    if (homeBps === null) return event;
    return {
      ...event,
      homeWinProbabilityBps: homeBps,
      liveOdds: true,
      marketPrices: { homeBps, awayBps: 10_000 - homeBps },
    };
  } catch {
    return event; // fail open: no price
  }
}

/** The slate with live prices on the games that have open markets. */
export async function withSchedulePrices(
  slate: PublicSlate,
  outcomesByGame: ReadonlyMap<string, readonly number[]>,
  read: PriceReader,
): Promise<PublicSlate> {
  if (outcomesByGame.size === 0) return slate;
  const events = await Promise.all(
    slate.events.map(async (event) => {
      const outcomes = outcomesByGame.get(event.providerEventId);
      if (!outcomes || !PRICED_STATUSES.has(event.status)) return event;
      return priced(event, outcomes, read);
    }),
  );
  return { ...slate, events };
}
