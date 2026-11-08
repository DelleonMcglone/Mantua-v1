/**
 * Task 112 — the prediction-market venues Mantua reads for free: Polymarket
 * (Gamma API) and Kalshi (trade API). One shape for both so the slate, the
 * brief and the standalone tool treat them alike.
 *
 * Rules carried here (spec §1.3, §6.1, §6.9): every quote is for the SAME
 * team as the rest of the row; a venue price for a game that is in play is
 * shown but never compared with a pregame line; a venue price is a
 * comparison reference, never an executable Mantua price.
 */
import type { EventRow } from "./agent-sports-tools.ts";
import { easternDate, easternKickoffLabel, phaseOf } from "./kickoff-context.ts";

export type Venue = "polymarket" | "kalshi";

export const VENUE_LABEL: Record<Venue, string> = { polymarket: "Polymarket", kalshi: "Kalshi" };

/** The spread market nearest to even money: `team` to win by more than `line`. */
export interface VenueSpread {
  team: string;
  line: number;
  coverBps: number;
}

/** The total market nearest to even money. */
export interface VenueTotal {
  line: number;
  overBps: number;
}

export interface VenueGame {
  venue: Venue;
  /** Polymarket slug or Kalshi event ticker. */
  id: string;
  title: string;
  url: string;
  /** Polymarket carries the kickoff; Kalshi carries only the Eastern date. */
  gameStartUtc: string | null;
  gameDateEastern: string | null;
  /** Nicknames (Polymarket) or abbreviations (Kalshi), away then home. */
  awayLabel: string;
  homeLabel: string;
  /** Mid prices, bps. */
  homeBps: number;
  awayBps: number;
  homeBidBps: number | null;
  homeAskBps: number | null;
  liquidityUsd: number | null;
  volumeUsd: number | null;
  updatedAt: string | null;
  /** The venue says the game is in play (Polymarket only; Kalshi never). */
  live: boolean;
  acceptingOrders: boolean;
  spread: VenueSpread | null;
  total: VenueTotal | null;
}

/** The slice a row carries: the venue's view of the row's team. */
export interface VenueQuote {
  bps: number;
  spreadBps: number | null;
  liquidityUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  url: string;
}

export function venueQuoteFor(g: VenueGame, side: "home" | "away"): VenueQuote {
  const bps = side === "home" ? g.homeBps : g.awayBps;
  const spread =
    g.homeBidBps !== null && g.homeAskBps !== null ? Math.abs(g.homeAskBps - g.homeBidBps) : null;
  return {
    bps,
    spreadBps: spread,
    liquidityUsd: g.liquidityUsd,
    updatedAt: g.updatedAt,
    live: g.live,
    url: g.url,
  };
}

/** Readable spread and total lines, with the venue named. */
export function spreadLine(g: VenueGame): string | null {
  if (!g.spread) return null;
  return `${VENUE_LABEL[g.venue]}: ${g.spread.team} −${g.spread.line.toFixed(1)} (${pct(g.spread.coverBps)} to cover)`;
}

export function totalLine(g: VenueGame): string | null {
  if (!g.total) return null;
  return `${VENUE_LABEL[g.venue]}: O/U ${g.total.line.toFixed(1)} (over ${pct(g.total.overBps)})`;
}

const pct = (bps: number): string => `${(bps / 100).toFixed(1)}%`;

/** "Houston Texans" → "texans"; "San Francisco 49ers" → "49ers". */
export function nicknameOf(teamName: string): string {
  const parts = teamName.trim().split(/\s+/);
  return (parts.at(-1) ?? teamName).toLowerCase();
}

/** Abbreviations that mean the same franchise across feeds. */
const ABBR_ALIASES: Record<string, string> = {
  LAR: "LA",
  JAX: "JAC",
  WSH: "WAS",
};
export function canonicalAbbr(abbr: string): string {
  const a = abbr.toUpperCase();
  return ABBR_ALIASES[a] ?? a;
}

/** A Mantua event's abbreviation for a side, from its team key ("nfl:LAC"). */
export function eventAbbr(
  e: Pick<EventRow, "homeTeamKey" | "awayTeamKey">,
  side: "home" | "away",
): string | null {
  const key = side === "home" ? e.homeTeamKey : e.awayTeamKey;
  const abbr = key?.split(":").at(1);
  return abbr ? canonicalAbbr(abbr) : null;
}

const KICKOFF_TOLERANCE_MS = 3 * 3_600_000;

/**
 * The venue's game for one of our events. Polymarket matches on both
 * nicknames and a kickoff within three hours; Kalshi on both abbreviations
 * and the Eastern calendar date (its API carries no kickoff).
 */
export function matchVenueGame(
  event: Pick<EventRow, "homeTeam" | "awayTeam" | "homeTeamKey" | "awayTeamKey" | "startsAt">,
  games: readonly VenueGame[],
): VenueGame | null {
  const home = nicknameOf(event.homeTeam);
  const away = nicknameOf(event.awayTeam);
  const homeAbbr = eventAbbr(event, "home");
  const awayAbbr = eventAbbr(event, "away");
  const t = event.startsAt.getTime();
  const date = easternDate(event.startsAt);
  const candidates = games.filter((g) => {
    if (g.venue === "polymarket") {
      return (
        g.homeLabel.toLowerCase() === home &&
        g.awayLabel.toLowerCase() === away &&
        g.gameStartUtc !== null &&
        Math.abs(Date.parse(g.gameStartUtc) - t) <= KICKOFF_TOLERANCE_MS
      );
    }
    return (
      homeAbbr !== null &&
      awayAbbr !== null &&
      canonicalAbbr(g.homeLabel) === homeAbbr &&
      canonicalAbbr(g.awayLabel) === awayAbbr &&
      g.gameDateEastern === date
    );
  });
  return (
    candidates.sort((a, b) => {
      const da = a.gameStartUtc === null ? 0 : Math.abs(Date.parse(a.gameStartUtc) - t);
      const db = b.gameStartUtc === null ? 0 : Math.abs(Date.parse(b.gameStartUtc) - t);
      return da - db;
    })[0] ?? null
  );
}

/** Both venues' listings, each null when its read failed (with the reason). */
export interface VenueSet {
  polymarket: VenueGame[] | null;
  kalshi: VenueGame[] | null;
  notes: Partial<Record<Venue, string>>;
}

export interface VenueMatches {
  polymarket: VenueGame | null;
  kalshi: VenueGame | null;
  notes: Partial<Record<Venue, string>>;
}

export function matchVenues(
  event: Pick<EventRow, "homeTeam" | "awayTeam" | "homeTeamKey" | "awayTeamKey" | "startsAt">,
  set: VenueSet,
): VenueMatches {
  return {
    polymarket: set.polymarket ? matchVenueGame(event, set.polymarket) : null,
    kalshi: set.kalshi ? matchVenueGame(event, set.kalshi) : null,
    notes: set.notes,
  };
}

export type VenueFetchers = Partial<Record<Venue, (league: string) => Promise<VenueGame[]>>>;

/**
 * Read the requested venues, each failure recorded as a note rather than
 * thrown: the slate must render with Polymarket down.
 */
export async function readVenues(
  fetchers: VenueFetchers,
  venues: readonly Venue[],
  league = "nfl",
): Promise<VenueSet> {
  const set: VenueSet = { polymarket: null, kalshi: null, notes: {} };
  await Promise.all(
    venues.map(async (v) => {
      const f = fetchers[v];
      if (!f) {
        set.notes[v] = `${VENUE_LABEL[v]} reader not configured`;
        return;
      }
      try {
        set[v] = await f(league);
      } catch (err) {
        set.notes[v] = err instanceof Error ? err.message : String(err);
      }
    }),
  );
  return set;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; set: VenueSet }>();

/**
 * The same read, cached for a minute per league + venue list: a slate scan
 * analyses a dozen games and must not fetch both venues a dozen times.
 */
export async function readVenuesCached(
  fetchers: VenueFetchers,
  venues: readonly Venue[],
  league = "nfl",
  nowMs: number = Date.now(),
): Promise<VenueSet> {
  const key = `${league}:${[...venues].sort().join(",")}`;
  const hit = cache.get(key);
  if (hit && nowMs - hit.at < CACHE_TTL_MS) return hit.set;
  const set = await readVenues(fetchers, venues, league);
  cache.set(key, { at: nowMs, set });
  return set;
}

/** Tests only. */
export function clearVenueCache(): void {
  cache.clear();
}

// ── the standalone tool's row ───────────────────────────────────────────────

export type VenueComparison =
  | "pregame"
  | "in play on the venue — not compared with a pregame line"
  | "not pregame on Mantua's feed — not compared"
  | "no sportsbook line on Mantua's feed";

export interface VenueRowQuote extends VenueQuote {
  /** venue − book for the row's favourite, points; null when not comparable. */
  gapVsBookPoints: number | null;
  comparison: VenueComparison;
  spreadLine: string | null;
  totalLine: string | null;
}

export interface PredictionMarketRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  /** The side the sportsbook favours; the first venue's favourite when no line. */
  favorite: string;
  favoriteSide: "home" | "away";
  /** The sportsbook reference line Mantua's feed carried, same team, bps. */
  bookBps: number | null;
  polymarket: VenueRowQuote | null;
  kalshi: VenueRowQuote | null;
}

function rowQuote(
  g: VenueGame,
  side: "home" | "away",
  bookBps: number | null,
  pregame: boolean,
): VenueRowQuote {
  const q = venueQuoteFor(g, side);
  const comparison: VenueComparison = g.live
    ? "in play on the venue — not compared with a pregame line"
    : !pregame
      ? "not pregame on Mantua's feed — not compared"
      : bookBps === null
        ? "no sportsbook line on Mantua's feed"
        : "pregame";
  return {
    ...q,
    gapVsBookPoints:
      comparison === "pregame" && bookBps !== null ? Math.round((q.bps - bookBps) / 10) / 10 : null,
    comparison,
    spreadLine: spreadLine(g),
    totalLine: totalLine(g),
  };
}

export function predictionMarketRowFor(
  event: EventRow,
  m: Pick<VenueMatches, "polymarket" | "kalshi">,
  nowMs: number,
): PredictionMarketRow | null {
  const first = m.polymarket ?? m.kalshi;
  if (!first) return null;
  const hours = (event.startsAt.getTime() - nowMs) / 3_600_000;
  const phase = phaseOf(event.status, hours);
  const bookHome = event.homeWinProbabilityBps ?? null;
  // Same team everywhere: the book's favourite when the feed has a line,
  // else the first venue's.
  const favoriteSide: "home" | "away" =
    bookHome !== null
      ? bookHome >= 5000
        ? "home"
        : "away"
      : first.homeBps >= 5000
        ? "home"
        : "away";
  const bookBps = bookHome === null ? null : favoriteSide === "home" ? bookHome : 10_000 - bookHome;
  const pregame = phase === "pregame";
  return {
    providerEventId: event.providerEventId,
    matchup: `${event.awayTeam} @ ${event.homeTeam}`,
    kickoffUtc: event.startsAt.toISOString(),
    kickoffEastern: easternKickoffLabel(event.startsAt),
    phase,
    favorite: favoriteSide === "home" ? event.homeTeam : event.awayTeam,
    favoriteSide,
    bookBps,
    polymarket: m.polymarket ? rowQuote(m.polymarket, favoriteSide, bookBps, pregame) : null,
    kalshi: m.kalshi ? rowQuote(m.kalshi, favoriteSide, bookBps, pregame) : null,
  };
}

export const PREDICTION_MARKET_NOTES = [
  "Polymarket prices are the mid of its order book from its public Gamma API; Kalshi prices are the mid of its yes bid and ask from its public trade API. Both are read at no cost and are comparison references, not executable Mantua prices.",
  "A game a venue marks in play carries an in-play price: it is shown, but never compared with a pregame line or a pregame Mantua estimate.",
  "Gap = Mantua − venue (or venue − book on the prices card) for the same team, in percentage points. A gap is a research priority, not an edge.",
  "Spread and total lines are each venue's market nearest to even money, named by venue; they are not sportsbook lines.",
] as const;
