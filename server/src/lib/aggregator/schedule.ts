/**
 * D-183 — the comparison page for every league off the NFL: the same rows
 * (Mantua, Polymarket, Kalshi: price, fees, cost for a stake, spread,
 * liquidity, history) for a game in any schedule league.
 *
 * The games come from the stored schedule (not the NFL's catalog), the
 * venues from their own series (lib/schedule/venue-prices.ts), matched by
 * both teams' names and the game's time (lib/schedule/venue-games.ts). A
 * soccer game has a third side, the Draw: "Arsenal Chelsea draw" prices
 * it, and its Mantua row is the Draw market (outcome 2). Nothing here is
 * estimated: a side a platform does not list is "no market found".
 */
import type { EventRow } from "../sports/agent-sports-tools.ts";
import type { Venue, VenueGame } from "../sports/prediction-markets.ts";
import { registryLeague } from "../schedule/registry.ts";
import {
  matchScheduleVenueGame,
  VENUE_SOURCES,
  type RawVenueGame,
} from "../schedule/venue-games.ts";
import {
  comparisonBase,
  mantuaSeries,
  memoOf,
  priceComparison,
  teamOf,
  venueSeries,
  clampStake,
  type AggregateInput,
  type AggregatorDeps,
  type VenueReadInfo,
} from "./aggregate.ts";
import { normaliseQuery, searchEvents } from "./search.ts";
import {
  AGGREGATOR_NOTES,
  PLATFORM_LABEL,
  type AggregateResult,
  type HistoryResult,
  type PlatformSeries,
  type Side,
  type SideReason,
} from "./types.ts";

/** A stored game in a schedule league, with what the comparison needs. */
export interface ScheduleGameRow extends EventRow {
  league: string;
  /** The stored sportsbook Draw line, bps; null off soccer or with no line. */
  lineDrawBps: number | null;
}

export interface ScheduleVenueRead {
  polymarket: RawVenueGame[] | null;
  kalshi: RawVenueGame[] | null;
  notes: Partial<Record<Venue, string>>;
  readAtMs?: number;
}

export interface ScheduleAggregatorDeps {
  /** Games in play or still to be played, in one league or all of them. */
  games: (nowMs: number, league?: string) => Promise<ScheduleGameRow[]>;
  game: (providerEventId: string, league: string) => Promise<ScheduleGameRow | null>;
  venues: (league: string) => Promise<ScheduleVenueRead>;
  /** Raw `prices-history` body of one Polymarket outcome token. */
  polymarketTokenHistory: (token: string) => Promise<unknown>;
  /** Raw candlesticks body of one Kalshi market. */
  kalshiMarketCandles: (marketTicker: string, nowMs: number) => Promise<unknown>;
}

const GAMES_TTL_MS = 30_000;
const BASE_TTL_MS = 30_000;
const DRAW_WORDS = new Set(["draw", "tie", "tied"]);

const isThreeWay = (league: string): boolean => registryLeague(league)?.sportId === "soccer";
const leagueName = (league: string): string => registryLeague(league)?.displayName ?? league;

/** "Arsenal Chelsea draw" → the search without its draw word, and whether it had one. */
export function splitDrawWord(query: string): { query: string; draw: boolean } {
  const words = normaliseQuery(query).split(" ");
  const kept = words.filter((w) => !DRAW_WORDS.has(w));
  return { query: kept.join(" "), draw: kept.length < words.length };
}

/** The side shown for a game opened by id: the sportsbook favourite of its
 *  stored line, the Draw never; the home team with no line. */
export function scheduleDefaultSide(
  g: Pick<ScheduleGameRow, "homeWinProbabilityBps" | "lineDrawBps">,
): { side: Side; sideReason: SideReason } {
  const home = g.homeWinProbabilityBps ?? null;
  if (home === null) return { side: "home", sideReason: "home team" };
  const away = 10_000 - home - (g.lineDrawBps ?? 0);
  return { side: home >= away ? "home" : "away", sideReason: "sportsbook favourite" };
}

const rowsFromCache = (rows: readonly ScheduleGameRow[]): ScheduleGameRow[] =>
  // A value from the shared cache has been through JSON: dates are text.
  rows.map((r) => ({ ...r, startsAt: new Date(r.startsAt) }));

function matchedFor(
  game: ScheduleGameRow,
  read: ScheduleVenueRead,
): { info: VenueReadInfo; matched: Record<Venue, VenueGame | null> } {
  return {
    info: {
      listed: { polymarket: read.polymarket !== null, kalshi: read.kalshi !== null },
      notes: read.notes,
      readAtMs: read.readAtMs ?? null,
    },
    matched: {
      polymarket: read.polymarket ? matchScheduleVenueGame(game, read.polymarket) : null,
      kalshi: read.kalshi ? matchScheduleVenueGame(game, read.kalshi) : null,
    },
  };
}

const SCHEDULE_NOTES = [
  "Off the NFL a Polymarket or Kalshi game is matched by both teams' names and the game's time; a game whose names do not both fit shows no market rather than another game's price.",
  'A soccer game has three markets on each platform: each team to win and the Draw. Add "draw" to a search to price the Draw.',
] as const;

/**
 * A search in one schedule league, or (league undefined) in every one of
 * them. The caller has checked that `deps.schedule` is set.
 */
export async function scheduleAggregate(
  deps: AggregatorDeps,
  input: AggregateInput,
  league: string | undefined,
  now: Date,
): Promise<AggregateResult> {
  const schedule = deps.schedule;
  const query = input.query.trim();
  const named = league ?? "all";
  if (!schedule || (league !== undefined && !(league in VENUE_SOURCES))) {
    return {
      status: "no_match",
      query,
      league: named,
      note: "That league is not compared on Polymarket or Kalshi.",
    };
  }
  const memo = memoOf(deps);
  const stakeUsd = clampStake(input.stakeUsd);
  const games = rowsFromCache(
    await memo(`aggregate:schedule:${named}`, GAMES_TTL_MS, () =>
      schedule.games(now.getTime(), league),
    ),
  );
  const split = splitDrawWord(query);
  const wantDraw = split.draw || input.side === "draw";
  const teamSide = input.side === "draw" ? undefined : input.side;
  const hits = searchEvents(games, split.query, now.getTime(), teamSide);
  if (hits.length === 0) {
    return {
      status: "no_match",
      query,
      league: named,
      note: `No upcoming or live ${league ? `${leagueName(league)} ` : ""}game matches that search. Try a team name (Arsenal, Celtics) or a matchup (Arsenal Chelsea).`,
    };
  }
  // One venue read per league among the hits, shared by its games.
  const reads = new Map<string, Promise<ScheduleVenueRead>>();
  const readFor = (l: string): Promise<ScheduleVenueRead> => {
    let r = reads.get(l);
    if (!r) {
      r = schedule.venues(l);
      reads.set(l, r);
    }
    return r;
  };
  const bases = await Promise.all(
    hits.map((h) => {
      const l = h.event.league;
      const threeWay = isThreeWay(l);
      const side: Side = wantDraw && threeWay ? "draw" : h.side;
      return memo(
        `aggregate:row:${l}:${h.event.providerEventId}:${side}`,
        BASE_TTL_MS,
        async () => {
          const { info, matched } = matchedFor(h.event, await readFor(l));
          return comparisonBase(deps, h.event, h.twins, l, side, info, matched, now, {
            league: l,
            leagueName: leagueName(l),
            threeWay,
          });
        },
      );
    }),
  );
  const results = await Promise.all(
    hits.map((hit, i) => {
      const b = bases[i];
      const reason: SideReason =
        b.comparison.side === "draw" ? "named in the search" : hit.sideReason;
      return priceComparison(deps, b, reason, stakeUsd);
    }),
  );
  return {
    status: "ok",
    query,
    league: league ?? results.at(0)?.league ?? named,
    stakeUsd,
    checkedAt: bases.map((b) => b.readAt).sort()[0] ?? now.toISOString(),
    results,
    notes: [...AGGREGATOR_NOTES, ...SCHEDULE_NOTES],
  };
}

/** The price history of one schedule game's side on every platform. */
export async function scheduleHistory(
  deps: AggregatorDeps,
  input: { providerEventId: string; side?: Side; league: string },
  now: Date,
): Promise<HistoryResult> {
  const schedule = deps.schedule;
  const game = schedule ? await schedule.game(input.providerEventId, input.league) : null;
  if (!schedule || !game) {
    return { status: "not_found", note: "No game with this id on Mantua's schedule." };
  }
  const threeWay = isThreeWay(game.league);
  const side: Side =
    input.side === "draw" && !threeWay
      ? scheduleDefaultSide(game).side
      : (input.side ?? scheduleDefaultSide(game).side);
  const read = await schedule.venues(game.league);
  const { info, matched } = matchedFor(game, read);
  const failedMantua: PlatformSeries = {
    platform: "mantua",
    label: PLATFORM_LABEL.mantua,
    status: "unavailable",
    note: "Mantua could not be read just now. Its history is unavailable, not estimated.",
  };
  const series = await Promise.all([
    mantuaSeries(deps.dbx, game, side).catch(() => failedMantua),
    venueSeries(
      deps,
      "polymarket",
      matched.polymarket,
      info.listed.polymarket,
      side,
      now.getTime(),
    ),
    venueSeries(deps, "kalshi", matched.kalshi, info.listed.kalshi, side, now.getTime()),
  ]);
  return {
    status: "ok",
    providerEventId: game.providerEventId,
    matchup: threeWay
      ? `${game.homeTeam} v ${game.awayTeam}`
      : `${game.awayTeam} @ ${game.homeTeam}`,
    team: teamOf(game, side),
    side,
    checkedAt: now.toISOString(),
    series,
    notes: [
      `Each series holds only the points its platform returned, for ${side === "draw" ? "the Draw" : "the same team to win"}; nothing is filled in between them.`,
      "Polymarket and Kalshi list a game for as long as it is open; once a game has settled its market is no longer matched here.",
    ],
  };
}
