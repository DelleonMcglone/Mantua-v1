/**
 * D-183 — `mantua_prediction_market_prices` for every league off the NFL:
 * Polymarket's and Kalshi's prices for a league's stored games, read from
 * their free public APIs, matched by both teams' names and the game's
 * time (venue-games.ts), beside the sportsbook line Mantua stored for the
 * same side. A soccer game carries its Draw as well. The result has the
 * NFL tool's shape, so the same card draws it.
 *
 * Read-only. A venue price is a comparison reference, never an
 * executable Mantua price; a game no venue lists is named as unmatched,
 * never given a price.
 */
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/index.ts";
import {
  PREDICTION_MARKET_NOTES,
  predictionMarketRowFor,
  VENUE_LABEL,
  type PredictionMarketRow,
  type Venue,
} from "../sports/prediction-markets.ts";
import { parseVenues } from "../sports/prediction-market-tool.ts";
import { registryLeague, SCHEDULE_COVERAGE } from "./registry.ts";
import {
  buildKalshiScheduleGames,
  matchScheduleVenueGame,
  parsePolymarketGame,
  VENUE_SOURCES,
  type RawVenueGame,
} from "./venue-games.ts";

const GAMMA_EVENTS_URL = "https://gamma-api.polymarket.com/events";
const KALSHI_MARKETS_URL = "https://api.elections.kalshi.com/trade-api/v2/markets";
const POLY_PAGE = 100;
/** Enough for a college basketball week: about 500 games were open on 2026-12-15. */
const POLY_PAGES = 8;
const KALSHI_PAGE = 1000;
const KALSHI_PAGES = 3;
const TIMEOUT_MS = 12_000;
const CACHE_MS = 60_000;
const DEFAULT_WINDOW_HOURS = 48;
const MAX_WINDOW_HOURS = 24 * 14;
const LIVE_SINCE_MS = 8 * 3_600_000;

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export interface ScheduleVenueSet {
  polymarket: RawVenueGame[] | null;
  kalshi: RawVenueGame[] | null;
  notes: Partial<Record<Venue, string>>;
  /** When this read began, unix ms: the age of every price in it. */
  readAtMs?: number;
}

export async function fetchPolymarketSchedule(
  fetchImpl: FetchLike,
  series: string,
): Promise<RawVenueGame[]> {
  const out: RawVenueGame[] = [];
  for (let page = 0; page < POLY_PAGES; page++) {
    const url = `${GAMMA_EVENTS_URL}?series_id=${encodeURIComponent(series)}&closed=false&limit=${String(POLY_PAGE)}&offset=${String(page * POLY_PAGE)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Polymarket Gamma API responded ${String(res.status)}`);
    const body: unknown = await res.json();
    if (!Array.isArray(body)) throw new Error("Polymarket Gamma API returned a non-array body");
    for (const e of body) {
      if (e && typeof e === "object") {
        const g = parsePolymarketGame(e as Record<string, unknown>);
        if (g) out.push(g);
      }
    }
    if (body.length < POLY_PAGE) break;
  }
  return out;
}

export async function fetchKalshiSchedule(
  fetchImpl: FetchLike,
  series: string,
): Promise<RawVenueGame[]> {
  const markets: Record<string, unknown>[] = [];
  let cursor = "";
  for (let page = 0; page < KALSHI_PAGES; page++) {
    const url = `${KALSHI_MARKETS_URL}?series_ticker=${encodeURIComponent(series)}&status=open&limit=${String(KALSHI_PAGE)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Kalshi API responded ${String(res.status)} for ${series}`);
    const body = (await res.json()) as { markets?: unknown; cursor?: unknown };
    if (!Array.isArray(body.markets)) throw new Error("Kalshi API returned no market list");
    for (const m of body.markets) {
      if (m && typeof m === "object") markets.push(m as Record<string, unknown>);
    }
    cursor = typeof body.cursor === "string" ? body.cursor : "";
    if (!cursor || body.markets.length < KALSHI_PAGE) break;
  }
  return buildKalshiScheduleGames(series, markets);
}

const cache = new Map<string, { at: number; set: ScheduleVenueSet }>();

/** Both venues for a league, cached a minute; a failure is a note, never a throw. */
export async function readScheduleVenues(
  league: string,
  fetchImpl: FetchLike = fetch,
  nowMs: number = Date.now(),
): Promise<ScheduleVenueSet> {
  const hit = cache.get(league);
  if (hit && nowMs - hit.at < CACHE_MS) return hit.set;
  const source = VENUE_SOURCES[league];
  const set: ScheduleVenueSet = { polymarket: null, kalshi: null, notes: {}, readAtMs: nowMs };
  if (!source) {
    set.notes = { polymarket: "league not listed", kalshi: "league not listed" };
    return set;
  }
  await Promise.all([
    fetchPolymarketSchedule(fetchImpl, source.polymarketSeries).then(
      (g) => {
        set.polymarket = g;
      },
      (err: unknown) => {
        set.notes.polymarket = err instanceof Error ? err.message : String(err);
      },
    ),
    fetchKalshiSchedule(fetchImpl, source.kalshiSeries).then(
      (g) => {
        set.kalshi = g;
      },
      (err: unknown) => {
        set.notes.kalshi = err instanceof Error ? err.message : String(err);
      },
    ),
  ]);
  cache.set(league, { at: nowMs, set });
  return set;
}

/** Tests only. */
export function clearScheduleVenueCache(): void {
  cache.clear();
}

export interface StoredScheduleGame {
  providerEventId: string;
  homeTeam: string;
  awayTeam: string;
  startsAt: Date;
  status: string;
  lineHomeBps: number | null;
  lineDrawBps: number | null;
}

async function readWindowGames(
  db: DB,
  league: string,
  nowMs: number,
  windowHours: number,
): Promise<StoredScheduleGame[]> {
  return db
    .select({
      providerEventId: events.providerEventId,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      startsAt: events.startsAt,
      status: events.status,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
    })
    .from(events)
    .innerJoin(leagues, eq(leagues.id, events.leagueId))
    .where(
      and(
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        eq(leagues.slug, league),
        inArray(events.status, ["scheduled", "in_progress"]),
        gte(events.startsAt, new Date(nowMs - LIVE_SINCE_MS)),
        lte(events.startsAt, new Date(nowMs + windowHours * 3_600_000)),
      ),
    )
    .orderBy(asc(events.startsAt))
    .limit(300);
}

export interface ScheduleVenueInput {
  league: string;
  windowHours?: unknown;
  team?: unknown;
  venues?: unknown;
}

/** Pure: the tool's result from the stored games and the venues' games. */
export function scheduleVenueResult(
  league: string,
  games: readonly StoredScheduleGame[],
  venueSet: ScheduleVenueSet,
  input: Omit<ScheduleVenueInput, "league">,
  now: Date,
): Record<string, unknown> {
  const venues = parseVenues(input.venues);
  const team = typeof input.team === "string" ? input.team.trim().toLowerCase() : "";
  const set: ScheduleVenueSet = {
    polymarket: venues.includes("polymarket") ? venueSet.polymarket : null,
    kalshi: venues.includes("kalshi") ? venueSet.kalshi : null,
    notes: Object.fromEntries(
      Object.entries(venueSet.notes).filter(([v]) => venues.includes(v as Venue)),
    ),
  };
  if (venues.every((v) => set[v] === null)) {
    return {
      status: "unavailable",
      source: venues.map((v) => VENUE_LABEL[v]).join(" and "),
      venueNotes: set.notes,
      note: `The prediction markets could not be read (${Object.values(set.notes).join("; ")}). Say the comparison is unavailable; do not estimate their prices and do not search the paid marketplace for them.`,
    };
  }
  const threeWay = registryLeague(league)?.sportId === "soccer";
  const rows: PredictionMarketRow[] = [];
  const unmatched: string[] = [];
  for (const g of games) {
    if (team && !`${g.homeTeam} ${g.awayTeam}`.toLowerCase().includes(team)) continue;
    // The stored line is the pregame one: in play there is no book to compare.
    const pregame = g.status === "scheduled";
    const row = predictionMarketRowFor(
      {
        providerEventId: g.providerEventId,
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        startsAt: g.startsAt,
        status: g.status,
        homeWinProbabilityBps: pregame ? g.lineHomeBps : null,
        drawBps: pregame ? g.lineDrawBps : null,
        homeFirst: threeWay,
      },
      {
        polymarket: set.polymarket ? matchScheduleVenueGame(g, set.polymarket) : null,
        kalshi: set.kalshi ? matchScheduleVenueGame(g, set.kalshi) : null,
      },
      now.getTime(),
    );
    if (row) rows.push(row);
    else
      unmatched.push(threeWay ? `${g.homeTeam} v ${g.awayTeam}` : `${g.awayTeam} @ ${g.homeTeam}`);
  }
  return {
    status: "ok",
    source: `${venues.map((v) => VENUE_LABEL[v]).join(" and ")} (public APIs, no payment)`,
    dataCheckedAt: now.toISOString(),
    league,
    kickoffFilter: null,
    venues,
    venueNotes: set.notes,
    matched: rows.length,
    games: rows,
    unmatched,
    notes: [
      ...PREDICTION_MARKET_NOTES,
      "Book = the sportsbook line Mantua stored for the same side before the game; in play there is none to compare.",
      "Outside the NFL a venue game is matched by both teams' names and the game's time; a game whose names do not both fit is listed as unmatched rather than given another game's price.",
      ...(threeWay
        ? [
            "A soccer game has three markets on each venue: each team to win and the draw. The draw is shown with its own book line.",
          ]
        : []),
    ],
    next: "The UI renders this as the prediction-markets card. In prose: where Polymarket and Kalshi disagree with each other or with the sportsbook line, which games are in play there (shown, not compared), and that none of it is an executable Mantua price. No Mantua model covers this league: give no Mantua estimate.",
  };
}

/** The tool for a schedule league; the caller has checked the league. */
export async function scheduleVenuePrices(
  db: DB,
  input: ScheduleVenueInput,
  now: Date = new Date(),
  read: (league: string) => Promise<ScheduleVenueSet> = (l) => readScheduleVenues(l),
): Promise<Record<string, unknown>> {
  const requested =
    typeof input.windowHours === "number" && Number.isFinite(input.windowHours)
      ? input.windowHours
      : DEFAULT_WINDOW_HOURS;
  const windowHours = Math.min(MAX_WINDOW_HOURS, Math.max(1, requested));
  const [games, venueSet] = await Promise.all([
    readWindowGames(db, input.league, now.getTime(), windowHours),
    read(input.league),
  ]);
  return { ...scheduleVenueResult(input.league, games, venueSet, input, now), windowHours };
}

/** The league a venue-prices call names, when it is one of the schedule
 *  leagues read here; null for the NFL and anything else (the NFL tool). */
export function scheduleVenueLeague(input: { league?: unknown }): string | null {
  const league = typeof input.league === "string" ? input.league.trim().toLowerCase() : "nfl";
  return league in VENUE_SOURCES ? league : null;
}
