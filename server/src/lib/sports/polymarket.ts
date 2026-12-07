/**
 * Task 111 / 112 — Polymarket NFL markets, read for free.
 *
 * The owner asked the agent to compare a slate against Polymarket; the
 * agent searched the x402 marketplace, found one paid Polymarket service
 * that settles on Base, could not pay it from the Arc buyer wallet, and
 * gave up. Polymarket's own Gamma API is public and unpaid, so the agent
 * never needed the marketplace for this. This module reads that API and
 * keeps, per NFL game, the moneyline plus the spread and total markets
 * nearest even money (Task 112), as one `VenueGame` the slate, the brief
 * and the prices tool share with Kalshi.
 */
import {
  nicknameOf,
  type VenueGame,
  type VenueSpread,
  type VenueTotal,
} from "./prediction-markets.ts";

export { nicknameOf };

export const GAMMA_EVENTS_URL = "https://gamma-api.polymarket.com/events";
const PAGE_SIZE = 100;
const MAX_PAGES = 6;
const FETCH_TIMEOUT_MS = 12_000;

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

/** Two outcomes with two prices in [0, 1], or null. */
function twoWay(m: Json): { outcomes: [string, string]; prices: [number, number] } | null {
  const outcomes = parseJsonArray(m["outcomes"])?.map((o) => clean(o, 40));
  const prices = parseJsonArray(m["outcomePrices"])?.map(Number);
  if (!outcomes || outcomes.length !== 2 || !prices || prices.length !== 2) return null;
  if (!prices.every((p) => Number.isFinite(p) && p >= 0 && p <= 1)) return null;
  return { outcomes: outcomes as [string, string], prices: prices as [number, number] };
}

const nearestEven = <T extends { bps: number }>(xs: T[]): T | null =>
  xs.sort((a, b) => Math.abs(a.bps - 5000) - Math.abs(b.bps - 5000))[0] ?? null;

/** Untraded spread and total markets sit at 50/50 with a few dollars of
 *  liquidity; only a market with real depth can be "nearest even money". */
const MIN_LINE_LIQUIDITY_USD = 100;
const hasDepth = (m: Json): boolean =>
  (num(m["liquidityNum"]) ?? num(m["liquidity"]) ?? 0) >= MIN_LINE_LIQUIDITY_USD;

/** The spread market nearest even money: "Spread: Texans (-1.5)". */
function spreadFrom(markets: readonly Json[]): VenueSpread | null {
  const rows: { team: string; line: number; coverBps: number; bps: number }[] = [];
  for (const m of markets) {
    if (m["sportsMarketType"] !== "spreads" || m["closed"] === true || !hasDepth(m)) continue;
    const q = str(m["question"]);
    const tw = twoWay(m);
    const sm = q ? /^Spread: (.+?) \(([+-]?\d+(?:\.\d)?)\)/.exec(q) : null;
    if (!tw || !sm) continue;
    const team = clean(sm[1], 40);
    const handicap = Number(sm[2]);
    const idx = tw.outcomes.findIndex((o) => o.toLowerCase() === team.toLowerCase());
    if (idx === -1 || handicap > 0) continue; // the favourite's handicap only
    const coverBps = toBps(tw.prices[idx === 0 ? 0 : 1]);
    rows.push({ team, line: Math.abs(handicap), coverBps, bps: coverBps });
  }
  const best = nearestEven(rows);
  return best ? { team: best.team, line: best.line, coverBps: best.coverBps } : null;
}

/** The total market nearest even money: "…: O/U 44.5". */
function totalFrom(markets: readonly Json[]): VenueTotal | null {
  const rows: { line: number; overBps: number; bps: number }[] = [];
  for (const m of markets) {
    if (m["sportsMarketType"] !== "totals" || m["closed"] === true || !hasDepth(m)) continue;
    const tw = twoWay(m);
    const line = num(m["line"]);
    if (!tw || line === null || tw.outcomes[0].toLowerCase() !== "over") continue;
    const overBps = toBps(tw.prices[0]);
    rows.push({ line, overBps, bps: overBps });
  }
  const best = nearestEven(rows);
  return best ? { line: best.line, overBps: best.overBps } : null;
}

/** One Gamma event → its game (moneyline, spread, total), or null when it is not a game. */
export function parseGammaEvent(e: Json): VenueGame | null {
  const slug = str(e["slug"]);
  const title = str(e["title"]);
  const markets = Array.isArray(e["markets"]) ? (e["markets"] as Json[]) : [];
  const ml = markets.find((m) => m["sportsMarketType"] === "moneyline");
  if (!slug || !SLUG_RE.test(slug) || !title || !ml) return null;
  const tw = twoWay(ml);
  if (!tw) return null;
  const gameStart = parseGameStart(ml["gameStartTime"]) ?? parseGameStart(e["endDate"]);
  if (!gameStart) return null;
  // Polymarket lists the away side first: "Texans vs. Chargers" is HOU @ LAC.
  const [awayLabel, homeLabel] = tw.outcomes;
  const [awayP, homeP] = tw.prices;
  // bestBid / bestAsk are quoted on the first (away) outcome.
  const awayBid = num(ml["bestBid"]);
  const awayAsk = num(ml["bestAsk"]);
  return {
    venue: "polymarket",
    id: slug,
    title: clean(title, 80),
    url: `https://polymarket.com/event/${slug}`,
    gameStartUtc: gameStart,
    gameDateEastern: null,
    awayLabel,
    homeLabel,
    homeBps: toBps(homeP),
    awayBps: toBps(awayP),
    homeBidBps: awayAsk === null ? null : toBps(1 - awayAsk),
    homeAskBps: awayBid === null ? null : toBps(1 - awayBid),
    awayBidBps: awayBid === null ? null : toBps(awayBid),
    awayAskBps: awayAsk === null ? null : toBps(awayAsk),
    bookSide: "away",
    liquidityUsd: num(ml["liquidityNum"]) ?? num(ml["liquidity"]),
    volumeUsd: num(ml["volume"]),
    updatedAt: str(ml["updatedAt"]),
    live: e["live"] === true,
    acceptingOrders: ml["acceptingOrders"] !== false,
    spread: spreadFrom(markets),
    total: totalFrom(markets),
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
): Promise<VenueGame[]> {
  const games: VenueGame[] = [];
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
