/**
 * Task 111 — Polymarket NFL moneyline prices, read for free.
 *
 * The owner asked the agent to compare a slate against Polymarket; the
 * agent searched the x402 marketplace, found one paid Polymarket service
 * that settles on Base, could not pay it from the Arc buyer wallet, and
 * gave up. Polymarket's own Gamma API is public and unpaid, so the agent
 * never needed the marketplace for this. This module reads that API,
 * keeps the moneyline market of each NFL game, and matches the games to
 * Mantua's canonical events by team nickname and kickoff.
 *
 * Rules carried here (spec §1.3, §6.1, §6.9): the probability is quoted
 * for the SAME team as the rest of the row; a game Polymarket marks live
 * carries an in-play price and is never set against a pregame line; a
 * Polymarket price is a comparison reference, never an executable Mantua
 * price. Nothing here forecasts and nothing here trades.
 */
import type { EventRow } from "./agent-sports-tools.ts";
import { easternKickoffLabel, phaseOf } from "./kickoff-context.ts";

export const GAMMA_EVENTS_URL = "https://gamma-api.polymarket.com/events";
const PAGE_SIZE = 100;
const MAX_PAGES = 6;
const FETCH_TIMEOUT_MS = 12_000;
/** A Polymarket kickoff within this many minutes of ours is the same game. */
const KICKOFF_TOLERANCE_MS = 3 * 3_600_000;

export interface PolymarketGame {
  slug: string;
  title: string;
  /** Nicknames as Polymarket prints them, e.g. "Texans", "49ers". */
  awayNickname: string;
  homeNickname: string;
  gameStartUtc: string;
  /** Mid prices as Polymarket publishes them, bps. */
  homeBps: number;
  awayBps: number;
  /** Best bid / ask on the home outcome, bps (null when the book is empty). */
  homeBidBps: number | null;
  homeAskBps: number | null;
  liquidityUsd: number | null;
  volumeUsd: number | null;
  updatedAt: string | null;
  /** Polymarket says the game is in play: the price is a live price. */
  live: boolean;
  acceptingOrders: boolean;
  url: string;
}

type Json = Record<string, unknown>;

const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
/** Third-party text: strip control characters and markup, cap the length. */
// eslint-disable-next-line no-control-regex
const UNSAFE_RE = /[\u0000-\u001f\u007f<>]/g;
const clean = (v: string, max: number): string => v.replace(UNSAFE_RE, "").trim().slice(0, max);
const SLUG_RE = /^[a-z0-9-]{3,80}$/;
const toBps = (p: number): number => Math.round(p * 10_000);

function parseJsonArray(v: unknown): string[] | null {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  if (typeof v !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

/** "2026-11-08 21:05:00+00" (Gamma) or ISO → ISO, or null. */
function parseGameStart(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+00$/.test(s)
    ? `${s.slice(0, 10)}T${s.slice(11, 19)}Z`
    : s;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** One Gamma event → its moneyline game, or null when it is not a game. */
export function parseGammaEvent(e: Json): PolymarketGame | null {
  const slug = str(e["slug"]);
  const title = str(e["title"]);
  const markets = Array.isArray(e["markets"]) ? (e["markets"] as Json[]) : [];
  const ml = markets.find((m) => m["sportsMarketType"] === "moneyline");
  if (!slug || !SLUG_RE.test(slug) || !title || !ml) return null;
  const outcomes = parseJsonArray(ml["outcomes"])?.map((o) => clean(o, 40));
  const prices = parseJsonArray(ml["outcomePrices"])?.map(Number);
  if (!outcomes || outcomes.length !== 2 || !prices || prices.length !== 2) return null;
  if (!prices.every((p) => Number.isFinite(p) && p >= 0 && p <= 1)) return null;
  const gameStart = parseGameStart(ml["gameStartTime"]) ?? parseGameStart(e["endDate"]);
  if (!gameStart) return null;
  // Polymarket lists the away side first: "Texans vs. Chargers" is HOU @ LAC.
  const [awayNickname, homeNickname] = outcomes as [string, string];
  const [awayP, homeP] = prices as [number, number];
  // bestBid / bestAsk are quoted on the first (away) outcome.
  const awayBid = num(ml["bestBid"]);
  const awayAsk = num(ml["bestAsk"]);
  return {
    slug,
    title: clean(title, 80),
    awayNickname,
    homeNickname,
    gameStartUtc: gameStart,
    homeBps: toBps(homeP),
    awayBps: toBps(awayP),
    homeBidBps: awayAsk === null ? null : toBps(1 - awayAsk),
    homeAskBps: awayBid === null ? null : toBps(1 - awayBid),
    liquidityUsd: num(ml["liquidityNum"]) ?? num(ml["liquidity"]),
    volumeUsd: num(ml["volume"]),
    updatedAt: str(ml["updatedAt"]),
    live: e["live"] === true,
    acceptingOrders: ml["acceptingOrders"] !== false,
    url: `https://polymarket.com/event/${slug}`,
  };
}

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

/**
 * Every open NFL game market on Polymarket (this and the coming weeks).
 * Pages the tag listing; stops early on a short page. Throws on a network
 * or HTTP failure so the caller can say "unavailable" rather than guess.
 */
export async function fetchPolymarketNflGames(
  fetchImpl: FetchLike = fetch,
  league = "nfl",
): Promise<PolymarketGame[]> {
  const games: PolymarketGame[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${GAMMA_EVENTS_URL}?tag_slug=${encodeURIComponent(league)}&closed=false&limit=${String(PAGE_SIZE)}&offset=${String(page * PAGE_SIZE)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Polymarket Gamma API responded ${String(res.status)}`);
    const body: unknown = await res.json();
    if (!Array.isArray(body)) throw new Error("Polymarket Gamma API returned a non-array body");
    for (const e of body) {
      if (e && typeof e === "object") {
        const g = parseGammaEvent(e as Json);
        if (g) games.push(g);
      }
    }
    if (body.length < PAGE_SIZE) break;
  }
  return games;
}

/** "Houston Texans" → "texans"; "San Francisco 49ers" → "49ers". */
export function nicknameOf(teamName: string): string {
  const parts = teamName.trim().split(/\s+/);
  return (parts.at(-1) ?? teamName).toLowerCase();
}

/** The Polymarket game for one of our events, by nicknames and kickoff. */
export function matchPolymarketGame(
  event: Pick<EventRow, "homeTeam" | "awayTeam" | "startsAt">,
  games: readonly PolymarketGame[],
): PolymarketGame | null {
  const home = nicknameOf(event.homeTeam);
  const away = nicknameOf(event.awayTeam);
  const t = event.startsAt.getTime();
  const candidates = games.filter(
    (g) =>
      g.homeNickname.toLowerCase() === home &&
      g.awayNickname.toLowerCase() === away &&
      Math.abs(Date.parse(g.gameStartUtc) - t) <= KICKOFF_TOLERANCE_MS,
  );
  return (
    candidates.sort(
      (a, b) => Math.abs(Date.parse(a.gameStartUtc) - t) - Math.abs(Date.parse(b.gameStartUtc) - t),
    )[0] ?? null
  );
}

/** The slice the slate row carries: the price for the row's team. */
export interface PolymarketQuote {
  /** Polymarket's probability for the row's favourite (same team), bps. */
  bps: number;
  /** Bid–ask width on that side, bps (null when no book). */
  spreadBps: number | null;
  liquidityUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  url: string;
}

export function polymarketQuoteFor(g: PolymarketGame, side: "home" | "away"): PolymarketQuote {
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

/** One row of `mantua_polymarket_prices` (Task 111). */
export interface PolymarketPriceRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  /** The side Polymarket prices above 50%. */
  favorite: string;
  favoriteSide: "home" | "away";
  /** Polymarket's mid for the favourite, bps. */
  polymarketBps: number;
  homeBps: number;
  awayBps: number;
  spreadBps: number | null;
  liquidityUsd: number | null;
  volumeUsd: number | null;
  updatedAt: string | null;
  /** Polymarket marks the game in play: an in-play price. */
  live: boolean;
  url: string;
  /** The sportsbook reference line Mantua's feed carried, same team, bps. */
  bookBps: number | null;
  /** polymarket − book for the favourite, points; null when not comparable. */
  gapVsBookPoints: number | null;
  comparison:
    | "pregame"
    | "in play on Polymarket — not compared with a pregame line"
    | "not pregame on Mantua's feed — not compared"
    | "no sportsbook line on Mantua's feed";
}

export function polymarketRowFor(
  event: EventRow,
  g: PolymarketGame,
  nowMs: number,
): PolymarketPriceRow {
  const hours = (event.startsAt.getTime() - nowMs) / 3_600_000;
  const phase = phaseOf(event.status, hours);
  const favoriteSide: "home" | "away" = g.homeBps >= 5000 ? "home" : "away";
  const q = polymarketQuoteFor(g, favoriteSide);
  const bookHome = event.homeWinProbabilityBps ?? null;
  const bookBps = bookHome === null ? null : favoriteSide === "home" ? bookHome : 10_000 - bookHome;
  const comparison: PolymarketPriceRow["comparison"] = g.live
    ? "in play on Polymarket — not compared with a pregame line"
    : phase !== "pregame"
      ? "not pregame on Mantua's feed — not compared"
      : bookBps === null
        ? "no sportsbook line on Mantua's feed"
        : "pregame";
  return {
    providerEventId: event.providerEventId,
    matchup: `${event.awayTeam} @ ${event.homeTeam}`,
    kickoffUtc: event.startsAt.toISOString(),
    kickoffEastern: easternKickoffLabel(event.startsAt),
    phase,
    favorite: favoriteSide === "home" ? event.homeTeam : event.awayTeam,
    favoriteSide,
    polymarketBps: q.bps,
    homeBps: g.homeBps,
    awayBps: g.awayBps,
    spreadBps: q.spreadBps,
    liquidityUsd: g.liquidityUsd,
    volumeUsd: g.volumeUsd,
    updatedAt: g.updatedAt,
    live: g.live,
    url: g.url,
    bookBps,
    gapVsBookPoints:
      comparison === "pregame" && bookBps !== null ? Math.round((q.bps - bookBps) / 10) / 10 : null,
    comparison,
  };
}

export const POLYMARKET_NOTES = [
  "Polymarket prices are the mid of its order book, read from Polymarket's public Gamma API at no cost — a comparison reference, not an executable Mantua price.",
  "A game Polymarket marks live carries an in-play price: it is shown, but never compared with a pregame line or a pregame Mantua estimate.",
  "Gap vs Polymarket = Mantua − Polymarket for the same team, in percentage points. A gap is a research priority, not an edge.",
] as const;
