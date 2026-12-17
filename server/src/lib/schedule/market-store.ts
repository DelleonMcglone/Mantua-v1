/**
 * The database reads behind schedule-league markets (D-183): the games the
 * planner looks at, the games with unsettled markets, and which planned
 * markets already exist. The rules live in the pure files beside this one.
 */
import { and, asc, eq, gt, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import { events, leagues, markets, resolutions, teams } from "../../db/schema/markets.ts";
import type { PlanGame } from "./market-plan.ts";
import { SCHEDULE_PROVIDER, type OpenGame } from "./market-resolution.ts";
import { SCHEDULE_LEAGUES } from "./registry.ts";

/** How far back a game may have started and still be looked at for
 *  settlement. The NFL's reclaim scan uses the same fourteen days. */
export const SETTLE_LOOKBACK_SECONDS = 14 * 24 * 3600;

const seconds = (d: Date | null): number | null =>
  d === null ? null : Math.floor(d.getTime() / 1000);

/** A league's games still to be played inside the horizon, soonest first. */
export async function readPlanGames(
  db: DB,
  leagueId: string,
  nowSeconds: number,
  horizonSeconds: number,
): Promise<PlanGame[]> {
  const homeTeams = alias(teams, "home_teams");
  const awayTeams = alias(teams, "away_teams");
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      status: events.status,
      startsAt: events.startsAt,
      timeTbd: events.timeTbd,
      seasonType: events.seasonType,
      homeAbbreviation: homeTeams.abbreviation,
      awayAbbreviation: awayTeams.abbreviation,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
      lineAt: events.lineAt,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .leftJoin(homeTeams, eq(homeTeams.id, events.homeTeamId))
    .leftJoin(awayTeams, eq(awayTeams.id, events.awayTeamId))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.provider, SCHEDULE_PROVIDER),
        eq(events.status, "scheduled"),
        gt(events.startsAt, new Date(nowSeconds * 1000)),
        lte(events.startsAt, new Date((nowSeconds + horizonSeconds) * 1000)),
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.providerEventId));
  return rows.map((r) => ({
    providerEventId: r.providerEventId,
    status: r.status,
    startsAtSeconds: Math.floor(r.startsAt.getTime() / 1000),
    timeTbd: r.timeTbd === true,
    seasonType: r.seasonType,
    homeAbbreviation: r.homeAbbreviation,
    awayAbbreviation: r.awayAbbreviation,
    lineHomeBps: r.lineHomeBps,
    lineDrawBps: r.lineDrawBps,
    lineAtSeconds: seconds(r.lineAt),
  }));
}

/**
 * Of these market ids, the ones already created with a pool AND funded.
 * An unfunded one (a partial seed, or one the old F-2 bug left unmarked)
 * goes back to the creation pass, which tops it up or marks it funded.
 */
export async function readCreatedMarketIds(
  db: DB,
  marketIds: readonly string[],
): Promise<Set<string>> {
  if (marketIds.length === 0) return new Set();
  const rows = await db
    .select({ marketId: markets.marketId })
    .from(markets)
    .where(
      and(
        inArray(markets.marketId, [...marketIds]),
        isNotNull(markets.poolId),
        isNotNull(markets.fundedAt),
      ),
    );
  return new Set(rows.map((r) => r.marketId.toLowerCase()));
}

export interface OpenLeagueGame {
  leagueId: string;
  startsAtSeconds: number;
  game: OpenGame;
}

/**
 * Schedule-league games with a market on this chain that has no resolution
 * yet, and that could need one now: the game has started, or it was called
 * off. A game still to be played is left out, so a pass with nothing to
 * settle reads nothing from the feed.
 */
export async function readOpenGames(
  db: DB,
  chainId: number,
  nowSeconds: number,
): Promise<OpenLeagueGame[]> {
  const rows = await db
    .select({
      leagueId: leagues.slug,
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      status: events.status,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      finalDetail: events.finalDetail,
      outcomeIndex: markets.outcomeIndex,
    })
    .from(markets)
    .innerJoin(events, eq(markets.eventId, events.id))
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(markets.chainId, chainId),
        eq(markets.marketType, "moneyline"),
        eq(events.provider, SCHEDULE_PROVIDER),
        inArray(
          leagues.slug,
          SCHEDULE_LEAGUES.map((l) => l.leagueId),
        ),
        gt(events.startsAt, new Date((nowSeconds - SETTLE_LOOKBACK_SECONDS) * 1000)),
        or(
          lte(events.startsAt, new Date(nowSeconds * 1000)),
          inArray(events.status, ["cancelled", "postponed"]),
        ),
        sql`not exists (select 1 from ${resolutions} where ${resolutions.marketId} = ${markets.marketId})`,
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.providerEventId), asc(markets.outcomeIndex));
  const byGame = new Map<string, OpenLeagueGame & { outcomes: number[] }>();
  for (const r of rows) {
    const key = `${r.leagueId}:${r.providerEventId}`;
    let entry = byGame.get(key);
    if (!entry) {
      const outcomes: number[] = [];
      entry = {
        leagueId: r.leagueId,
        startsAtSeconds: Math.floor(r.startsAt.getTime() / 1000),
        outcomes,
        game: {
          providerEventId: r.providerEventId,
          outcomes,
          status: r.status,
          homeScore: r.homeScore,
          awayScore: r.awayScore,
          finalDetail: r.finalDetail,
        },
      };
      byGame.set(key, entry);
    }
    entry.outcomes.push(r.outcomeIndex);
  }
  return [...byGame.values()].map(({ leagueId, startsAtSeconds, game }) => ({
    leagueId,
    startsAtSeconds,
    game,
  }));
}

/**
 * Record that the settlement pass has just seen these games in the feed.
 * The schedule sync leaves an unchanged game's row alone, so a finished
 * game's `last_polled_at` would otherwise stand still and the gate's
 * "ingestion stale" check would hold its markets for ever. Nothing else on
 * the row moves: the stored score stays the earlier read the pass compares
 * the feed against.
 */
export async function markPolled(
  db: DB,
  providerEventIds: readonly string[],
  at: Date,
): Promise<void> {
  if (providerEventIds.length === 0) return;
  await db
    .update(events)
    .set({ lastPolledAt: at })
    .where(
      and(
        eq(events.provider, SCHEDULE_PROVIDER),
        inArray(events.providerEventId, [...providerEventIds]),
      ),
    );
}
