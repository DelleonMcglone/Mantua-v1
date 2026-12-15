/**
 * The database reads behind a schedule league's Research (research.ts):
 * the game and its stored sportsbook line, the game's facts
 * (game-facts-store.ts) and the side's market (the agent's own
 * `getMarketOverview`). Reads only. A game outside the schedule leagues
 * (the NFL) is not one: `scheduleGameLeague` says null and the NFL's own
 * analysis answers instead.
 */
import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues, markets } from "../../db/schema/index.ts";
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { readGameFacts } from "./game-facts-store.ts";
import { registryLeague, SCHEDULE_COVERAGE, type RegistryLeague } from "./registry.ts";
import { buildScheduleResearch, type ScheduleResearch } from "./research.ts";

/** The schedule league a game belongs to, or null (NFL, unknown game). */
export async function scheduleGameLeague(
  db: DB,
  providerEventId: string,
): Promise<RegistryLeague | null> {
  const rows = await db
    .select({ slug: leagues.slug })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(eq(events.providerEventId, providerEventId), eq(leagues.coverage, SCHEDULE_COVERAGE)),
    )
    .limit(1);
  const slug = rows.at(0)?.slug;
  return slug ? (registryLeague(slug) ?? null) : null;
}

/** A market's game and side, for a read that names the market by id. */
export async function marketEvent(
  db: DB,
  marketId: string,
): Promise<{ providerEventId: string; outcomeIndex: number } | null> {
  const rows = await db
    .select({ providerEventId: events.providerEventId, outcomeIndex: markets.outcomeIndex })
    .from(markets)
    .innerJoin(events, eq(markets.eventId, events.id))
    .where(eq(markets.marketId, marketId))
    .limit(1);
  return rows.at(0) ?? null;
}

/** One market of the game, as `getMarketOverview` lists it. */
interface OverviewMarket {
  marketId: string;
  outcomeIndex: number;
  price: { impliedProbabilityBps: number; ageSeconds: number } | null;
  liquidityUsdc: number | null;
}

export interface ScheduleResearchDeps {
  /** `getMarketOverview(dbx, { providerEventId })` in production. */
  overview: (providerEventId: string) => Promise<Record<string, unknown>>;
  now?: () => number;
}

export async function readScheduleResearch(
  db: DB,
  league: RegistryLeague,
  providerEventId: string,
  outcomeIndex: 0 | 1 | 2,
  deps: ScheduleResearchDeps,
): Promise<ScheduleResearch | { status: "not_found" | "unavailable"; reason: string }> {
  const threeWay = league.sportId === "soccer";
  if (outcomeIndex === 2 && !threeWay) {
    return { status: "not_found", reason: `A ${league.displayName} game has no Draw market.` };
  }
  const rows = await db
    .select({
      status: events.status,
      startsAt: events.startsAt,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
      lineBook: events.lineBook,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(and(eq(events.providerEventId, providerEventId), eq(leagues.slug, league.leagueId)))
    .limit(1);
  const game = rows.at(0);
  if (!game) return { status: "not_found", reason: "No game with this id is stored." };

  const now = deps.now?.() ?? Date.now();
  const [facts, overview] = await Promise.all([
    readGameFacts(db, league, providerEventId, now).catch(() => null),
    deps.overview(providerEventId).catch(() => null),
  ]);
  const markets = overview?.["status"] === "ok" ? (overview["markets"] as OverviewMarket[]) : [];
  const m = markets.find((x) => x.outcomeIndex === outcomeIndex) ?? null;

  return buildScheduleResearch({
    league: league.leagueId,
    leagueName: league.displayName,
    providerEventId,
    outcomeIndex,
    threeWay,
    status: game.status,
    startsAt: game.startsAt.getTime(),
    home: { name: sanitizeProviderString(game.homeTeam), abbreviation: null },
    away: { name: sanitizeProviderString(game.awayTeam), abbreviation: null },
    homeScore: game.homeScore,
    awayScore: game.awayScore,
    market: m
      ? {
          marketId: m.marketId,
          impliedProbabilityBps: m.price?.impliedProbabilityBps ?? null,
          ageSeconds: m.price?.ageSeconds ?? null,
          liquidityUsdc: m.liquidityUsdc,
        }
      : null,
    line:
      game.lineHomeBps === null
        ? null
        : { homeBps: game.lineHomeBps, drawBps: game.lineDrawBps, book: game.lineBook },
    facts,
  });
}

/**
 * The Research read for any game, when it is a schedule league's: null
 * when the game is not one (the NFL answers with its own analysis then).
 */
export async function scheduleResearchFor(
  db: DB,
  providerEventId: string,
  outcomeIndex: 0 | 1 | 2,
  deps: ScheduleResearchDeps,
): Promise<Awaited<ReturnType<typeof readScheduleResearch>> | null> {
  const league = await scheduleGameLeague(db, providerEventId);
  return league ? readScheduleResearch(db, league, providerEventId, outcomeIndex, deps) : null;
}
