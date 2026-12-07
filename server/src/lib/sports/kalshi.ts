/**
 * Task 112 — Kalshi NFL game, spread and total markets, read for free from
 * Kalshi's public trade API (no key needed for market data).
 *
 * Series: KXNFLGAME (winner, one market per team), KXNFLSPREAD (one market
 * per team per strike: "X wins by over N.5"), KXNFLTOTAL (one market per
 * strike: "over N.5 points"). Event tickers encode the Eastern date and
 * the two abbreviations, away then home: KXNFLGAME-26NOV08TBCHI is Tampa
 * Bay at Chicago on 2026-11-08. Prices are dollars per contract.
 */
import type { VenueGame, VenueSpread, VenueTotal } from "./prediction-markets.ts";

export const KALSHI_API = "https://api.elections.kalshi.com/trade-api/v2";
const SERIES = { game: "KXNFLGAME", spread: "KXNFLSPREAD", total: "KXNFLTOTAL" } as const;
const PAGE_LIMIT = 1000;
const MAX_PAGES = 4;
const FETCH_TIMEOUT_MS = 12_000;

type Json = Record<string, unknown>;

const dollars = (v: unknown): number | null => {
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const toBps = (p: number): number => Math.round(p * 10_000);
// eslint-disable-next-line no-control-regex
const UNSAFE_RE = /[\u0000-\u001f\u007f<>]/g;
const clean = (v: string, max: number): string => v.replace(UNSAFE_RE, "").trim().slice(0, max);
const TICKER_RE = /^[A-Z0-9-]{3,64}$/;

const MONTHS: Record<string, string> = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

export interface KalshiEventKey {
  series: string;
  /** "2026-11-08" — the Eastern date in the ticker. */
  dateEastern: string;
  /** The AWAYHOME run of letters, still to be split with the team suffixes. */
  teams: string;
}

/** "KXNFLGAME-26NOV08TBCHI" → series, Eastern date, "TBCHI". */
export function parseEventTicker(ticker: string): KalshiEventKey | null {
  const m = /^([A-Z0-9]+)-(\d{2})([A-Z]{3})(\d{2})([A-Z]{4,8})$/.exec(ticker);
  if (!m) return null;
  const month = MONTHS[m[3]];
  if (!month) return null;
  return {
    series: m[1],
    dateEastern: `20${m[2]}-${month}-${m[4]}`,
    teams: m[5],
  };
}

/** A book wider than this is a placeholder, not a price. */
const MAX_BOOK_WIDTH = 0.1;

/** Mid of a tight yes bid/ask in bps, else the last traded price; null
 *  when there is neither (a far-out strike with a 1¢–98¢ placeholder book
 *  and no trades is not a quote). */
function yesBps(m: Json): number | null {
  const bid = dollars(m["yes_bid_dollars"]);
  const ask = dollars(m["yes_ask_dollars"]);
  if (bid !== null && ask !== null && ask > 0 && ask - bid <= MAX_BOOK_WIDTH) {
    return toBps((bid + ask) / 2);
  }
  const last = dollars(m["last_price_dollars"]);
  const volume = dollars(m["volume_fp"]) ?? 0;
  return last === null || volume <= 0 ? null : toBps(last);
}

interface GameSide {
  abbr: string;
  bps: number;
  bidBps: number | null;
  askBps: number | null;
  volume: number | null;
  openInterest: number | null;
  updatedAt: string | null;
}

/** Group the three series' markets into one VenueGame per event. */
export function buildKalshiGames(markets: readonly Json[]): VenueGame[] {
  const games = new Map<string, { key: KalshiEventKey; sides: GameSide[] }>();
  const spreads = new Map<string, { team: string; line: number; coverBps: number }[]>();
  const totals = new Map<string, { line: number; overBps: number }[]>();

  for (const m of markets) {
    const ticker = str(m["ticker"]);
    const eventTicker = str(m["event_ticker"]);
    if (!ticker || !eventTicker || !TICKER_RE.test(ticker) || !TICKER_RE.test(eventTicker)) {
      continue;
    }
    const key = parseEventTicker(eventTicker);
    if (!key) continue;
    const suffix = ticker.slice(eventTicker.length + 1);
    const bps = yesBps(m);
    if (bps === null) continue;
    const gameKey = `${key.dateEastern}:${key.teams}`;
    if (key.series === SERIES.game) {
      if (!/^[A-Z]{2,4}$/.test(suffix)) continue;
      const bid = dollars(m["yes_bid_dollars"]);
      const ask = dollars(m["yes_ask_dollars"]);
      const entry = games.get(gameKey) ?? { key, sides: [] };
      entry.sides.push({
        abbr: suffix,
        bps,
        bidBps: bid === null ? null : toBps(bid),
        askBps: ask === null ? null : toBps(ask),
        volume: dollars(m["volume_fp"]),
        openInterest: dollars(m["open_interest_fp"]),
        updatedAt: str(m["updated_time"]),
      });
      games.set(gameKey, entry);
    } else if (key.series === SERIES.spread) {
      const sm = /^([A-Z]{2,4})(\d+)$/.exec(suffix);
      const line = dollars(m["floor_strike"]);
      if (!sm || line === null) continue;
      const list = spreads.get(gameKey) ?? [];
      list.push({ team: sm[1], line, coverBps: bps });
      spreads.set(gameKey, list);
    } else if (key.series === SERIES.total) {
      const line = dollars(m["floor_strike"]);
      if (line === null) continue;
      const list = totals.get(gameKey) ?? [];
      list.push({ line, overBps: bps });
      totals.set(gameKey, list);
    }
  }

  const nearestEven = <T extends { bps: number }>(xs: T[]): T | null =>
    xs.sort((a, b) => Math.abs(a.bps - 5000) - Math.abs(b.bps - 5000))[0] ?? null;

  const out: VenueGame[] = [];
  for (const [gameKey, g] of games) {
    if (g.sides.length !== 2) continue;
    // The event ticker lists away then home: the side whose abbreviation
    // starts the run is the away side.
    const [a, b] = g.sides as [GameSide, GameSide];
    const away = g.key.teams.startsWith(a.abbr) && g.key.teams.endsWith(b.abbr) ? a : b;
    const home = away === a ? b : a;
    if (`${away.abbr}${home.abbr}` !== g.key.teams) continue;
    const sp = nearestEven((spreads.get(gameKey) ?? []).map((s) => ({ ...s, bps: s.coverBps })));
    const spread: VenueSpread | null = sp
      ? { team: sp.team, line: sp.line, coverBps: sp.coverBps }
      : null;
    const tt = nearestEven((totals.get(gameKey) ?? []).map((t) => ({ ...t, bps: t.overBps })));
    const total: VenueTotal | null = tt ? { line: tt.line, overBps: tt.overBps } : null;
    out.push({
      venue: "kalshi",
      id: clean(`${SERIES.game}-${tickerDate(g.key.dateEastern)}${g.key.teams}`, 64),
      title: clean(`${away.abbr} at ${home.abbr} (${g.key.dateEastern})`, 80),
      url: `https://kalshi.com/markets/${SERIES.game.toLowerCase()}`,
      gameStartUtc: null,
      gameDateEastern: g.key.dateEastern,
      awayLabel: away.abbr,
      homeLabel: home.abbr,
      homeBps: home.bps,
      awayBps: away.bps,
      homeBidBps: home.bidBps,
      homeAskBps: home.askBps,
      // Kalshi lists one market per team, each with its own book: the away
      // side is priced and quoted from its own market, never as 1 − home
      // (the two differ by the spread, and a tie pays neither).
      awayBidBps: away.bidBps,
      awayAskBps: away.askBps,
      bookSide: "both",
      liquidityUsd: null,
      volumeUsd: Math.round(((home.volume ?? 0) + (away.volume ?? 0)) * 100) / 100 || null,
      // `updated_time` is when Kalshi last changed the market's record, not
      // when its price was read: callers must not show it as a price's age.
      updatedAt:
        [home.updatedAt, away.updatedAt]
          .filter((x): x is string => x !== null)
          .sort()
          .at(-1) ?? null,
      // Kalshi publishes no in-play flag; `venueIsLive` decides from the
      // game's phase on Mantua's schedule.
      live: false,
      acceptingOrders: true,
      spread,
      total,
    });
  }
  return out;
}

/** "2026-11-08" → "26NOV08". */
function tickerDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  const mon = Object.entries(MONTHS).find(([, v]) => v === m)?.[0] ?? "JAN";
  return `${y.slice(2)}${mon}${d}`;
}

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

async function fetchSeries(fetchImpl: FetchLike, series: string): Promise<Json[]> {
  const out: Json[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${KALSHI_API}/markets?series_ticker=${series}&status=open&limit=${String(PAGE_LIMIT)}${
      cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
    }`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Kalshi API responded ${String(res.status)} for ${series}`);
    const body = (await res.json()) as { markets?: unknown; cursor?: unknown };
    const markets = Array.isArray(body.markets) ? (body.markets as Json[]) : [];
    out.push(...markets);
    cursor = str(body.cursor);
    if (!cursor || markets.length < PAGE_LIMIT) break;
  }
  return out;
}

/**
 * Every open NFL game on Kalshi with its winner prices and, where listed,
 * the spread and total nearest even money. Throws on a network or HTTP
 * failure so the caller says "unavailable" rather than guessing.
 */
export async function fetchKalshiNflGames(fetchImpl: FetchLike = fetch): Promise<VenueGame[]> {
  const [game, spread, total] = await Promise.all([
    fetchSeries(fetchImpl, SERIES.game),
    fetchSeries(fetchImpl, SERIES.spread),
    fetchSeries(fetchImpl, SERIES.total),
  ]);
  return buildKalshiGames([...game, ...spread, ...total]);
}
