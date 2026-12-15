/**
 * D-183 — Polymarket and Kalshi game prices for every league off the NFL,
 * read from their free public APIs, parsed and matched to Mantua's stored
 * games. Pure: the network reads are in venue-read.ts.
 *
 * The NFL's readers (lib/sports/polymarket.ts, kalshi.ts) match on NFL
 * nicknames and abbreviations. Other leagues' venues name teams their own
 * way: Polymarket by nickname ("Cavaliers"), school ("Kennesaw State") or
 * club ("Manchester City FC"); Kalshi by city or club ("Los Angeles L",
 * "Manchester City"). So a venue game is matched by both teams' names and
 * the game's time, and a game whose names do not both fit is left
 * unmatched: no price is better than another game's price.
 *
 * A soccer game has three markets on both venues: each team to win, and
 * the draw ("Draw (…)" on Polymarket, "Tie" on Kalshi).
 */
import { easternDate } from "../sports/kickoff-context.ts";
import type { VenueGame } from "../sports/prediction-markets.ts";

/** Where each league's games are listed: Polymarket's series id (from
 *  its /sports list) and Kalshi's game series. Checked against both
 *  public APIs on 2026-12-15. */
export const VENUE_SOURCES: Readonly<
  Partial<Record<string, { polymarketSeries: string; kalshiSeries: string }>>
> = {
  nba: { polymarketSeries: "10345", kalshiSeries: "KXNBAGAME" },
  wnba: { polymarketSeries: "10105", kalshiSeries: "KXWNBAGAME" },
  mlb: { polymarketSeries: "3", kalshiSeries: "KXMLBGAME" },
  nhl: { polymarketSeries: "10346", kalshiSeries: "KXNHLGAME" },
  ncaaf: { polymarketSeries: "12756", kalshiSeries: "KXNCAAFGAME" },
  ncaam: { polymarketSeries: "10470", kalshiSeries: "KXNCAAMBGAME" },
  ncaaw: { polymarketSeries: "10471", kalshiSeries: "KXNCAAWBGAME" },
  mls: { polymarketSeries: "10189", kalshiSeries: "KXMLSGAME" },
  epl: { polymarketSeries: "10188", kalshiSeries: "KXEPLGAME" },
  laliga: { polymarketSeries: "10193", kalshiSeries: "KXLALIGAGAME" },
  bundesliga: { polymarketSeries: "10194", kalshiSeries: "KXBUNDESLIGAGAME" },
  seriea: { polymarketSeries: "10203", kalshiSeries: "KXSERIEAGAME" },
  ligue1: { polymarketSeries: "10195", kalshiSeries: "KXLIGUE1GAME" },
  ligamx: { polymarketSeries: "10290", kalshiSeries: "KXLIGAMXGAME" },
  ucl: { polymarketSeries: "10204", kalshiSeries: "KXUCLGAME" },
  uel: { polymarketSeries: "10209", kalshiSeries: "KXUELGAME" },
};

type Json = Record<string, unknown>;

export interface RawSide {
  label: string;
  bps: number;
  bidBps: number | null;
  askBps: number | null;
  /** This side's price history key: Polymarket's outcome token, Kalshi's
   *  market ticker; null when the venue gave none. */
  historyKey?: string | null;
}

/** One venue game before its sides are known as home and away. */
export interface RawVenueGame {
  venue: "polymarket" | "kalshi";
  id: string;
  title: string;
  url: string;
  /** Polymarket carries the start; Kalshi only the Eastern date. */
  startUtc: string | null;
  dateEastern: string | null;
  teams: [RawSide, RawSide];
  draw: RawSide | null;
  /** Polymarket two-way: its one book is quoted on the first team. */
  bookOnFirst?: boolean;
  liquidityUsd: number | null;
  volumeUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  acceptingOrders: boolean;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
// eslint-disable-next-line no-control-regex
const UNSAFE_RE = /[\u0000-\u001f\u007f<>]/g;
const clean = (v: string, max: number): string => v.replace(UNSAFE_RE, "").trim().slice(0, max);
const toBps = (p: number): number => Math.round(p * 10_000);
const SLUG_RE = /^[a-z0-9-]{3,100}$/;
const TICKER_RE = /^[A-Z0-9-]{3,64}$/;
const TOKEN_RE = /^\d{6,90}$/;
const token = (v: string | undefined): string | null => (v && TOKEN_RE.test(v) ? v : null);
const prob = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 && n <= 1 ? n : null;
};

function jsonArray(v: unknown): string[] | null {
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
function isoStart(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+00$/.test(s)
    ? `${s.slice(0, 10)}T${s.slice(11, 19)}Z`
    : s;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/**
 * One Gamma event → its game, or null when it is not a game. A two-way
 * game is one market with the two teams as outcomes (its bid and ask are
 * on the first outcome). A soccer game is three yes/no markets, the draw's
 * titled "Draw (…)".
 */
export function parsePolymarketGame(e: Json): RawVenueGame | null {
  const slug = str(e["slug"]);
  const title = str(e["title"]);
  const markets = (Array.isArray(e["markets"]) ? (e["markets"] as Json[]) : []).filter(
    (m) => m["sportsMarketType"] === "moneyline" && m["closed"] !== true,
  );
  const first = markets.at(0);
  if (!slug || !SLUG_RE.test(slug) || !title || !first) return null;
  const startUtc = isoStart(first["gameStartTime"]);
  if (!startUtc) return null;
  const common = {
    venue: "polymarket" as const,
    id: slug,
    title: clean(title, 100),
    url: `https://polymarket.com/event/${slug}`,
    startUtc,
    dateEastern: null,
    updatedAt: str(first["updatedAt"]),
    live: e["live"] === true,
  };

  if (markets.length === 1) {
    const outcomes = jsonArray(first["outcomes"])?.map((o) => clean(o, 60));
    const prices = jsonArray(first["outcomePrices"])?.map(prob);
    if (outcomes?.length !== 2 || prices?.length !== 2) return null;
    const [p0, p1] = prices;
    if (p0 === null || p1 === null) return null;
    const bid = prob(first["bestBid"]);
    const ask = prob(first["bestAsk"]);
    const tokens = jsonArray(first["clobTokenIds"]);
    return {
      ...common,
      bookOnFirst: true,
      teams: [
        {
          label: outcomes[0] ?? "",
          bps: toBps(p0),
          bidBps: bid === null ? null : toBps(bid),
          askBps: ask === null ? null : toBps(ask),
        },
        {
          label: outcomes[1] ?? "",
          bps: toBps(p1),
          bidBps: ask === null ? null : toBps(1 - ask),
          askBps: bid === null ? null : toBps(1 - bid),
          historyKey: token(tokens?.[1]),
        },
      ],
      draw: null,
      liquidityUsd: num(first["liquidityNum"]),
      volumeUsd: num(first["volume"]),
      acceptingOrders: first["acceptingOrders"] !== false,
    };
  }

  // Three yes/no markets: each team, and the draw.
  const sides: RawSide[] = [];
  let draw: RawSide | null = null;
  let liquidity = 0;
  let accepting = true;
  for (const m of markets) {
    const name = str(m["groupItemTitle"]);
    const yes = prob(jsonArray(m["outcomePrices"])?.[0]);
    if (!name || yes === null) return null;
    const bid = prob(m["bestBid"]);
    const ask = prob(m["bestAsk"]);
    const side: RawSide = {
      label: clean(name, 80),
      bps: toBps(yes),
      bidBps: bid === null ? null : toBps(bid),
      askBps: ask === null ? null : toBps(ask),
      // The Yes token is the first.
      historyKey: token(jsonArray(m["clobTokenIds"])?.[0]),
    };
    if (/^draw\b/i.test(name)) draw = side;
    else sides.push(side);
    liquidity += num(m["liquidityNum"]) ?? 0;
    if (m["acceptingOrders"] === false) accepting = false;
  }
  if (sides.length !== 2 || !draw) return null;
  const [a, b] = sides as [RawSide, RawSide];
  return {
    ...common,
    teams: [a, b],
    draw,
    liquidityUsd: liquidity > 0 ? liquidity : null,
    volumeUsd: null,
    acceptingOrders: accepting,
  };
}

/** A Kalshi book wider than this is a placeholder, not a price. */
const MAX_BOOK_WIDTH = 0.1;

function kalshiSide(m: Json): RawSide | null {
  const label = str(m["yes_sub_title"]);
  const ticker = str(m["ticker"]);
  if (!label) return null;
  const bid = num(m["yes_bid_dollars"]);
  const ask = num(m["yes_ask_dollars"]);
  let bps: number | null = null;
  if (bid !== null && ask !== null && ask > 0 && ask - bid <= MAX_BOOK_WIDTH) {
    bps = toBps((bid + ask) / 2);
  } else {
    const last = num(m["last_price_dollars"]);
    const volume = num(m["volume_fp"]) ?? 0;
    if (last !== null && volume > 0) bps = toBps(last);
  }
  if (bps === null) return null;
  return {
    label: clean(label, 60),
    bps,
    bidBps: bid === null ? null : toBps(bid),
    askBps: ask === null ? null : toBps(ask),
    historyKey: ticker && TICKER_RE.test(ticker) ? ticker : null,
  };
}

const MONTHS: Partial<Record<string, string>> = {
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

/** "KXEPLGAME-26DEC29EVEMCI" → "2026-12-29", the Eastern date in the ticker. */
export function kalshiEventDate(eventTicker: string): string | null {
  const m = /^[A-Z0-9]+-(\d{2})([A-Z]{3})(\d{2})[A-Z0-9]+$/.exec(eventTicker);
  const month = m ? MONTHS[m[2]] : undefined;
  return m && month ? `20${m[1]}-${month}-${m[3]}` : null;
}

/** A series' open markets, one game per event: two teams, and a soccer
 *  game's "Tie". A game with a side that has no usable price is left out. */
export function buildKalshiScheduleGames(series: string, markets: readonly Json[]): RawVenueGame[] {
  const byEvent = new Map<
    string,
    { team: RawSide[]; draw: RawSide | null; ok: boolean; updatedAt: string | null; volume: number }
  >();
  for (const m of markets) {
    const ticker = str(m["ticker"]);
    const event = str(m["event_ticker"]);
    if (!ticker || !event || !TICKER_RE.test(ticker) || !TICKER_RE.test(event)) continue;
    const entry = byEvent.get(event) ?? {
      team: [],
      draw: null,
      ok: true,
      updatedAt: null,
      volume: 0,
    };
    byEvent.set(event, entry);
    const side = kalshiSide(m);
    if (!side) {
      entry.ok = false;
      continue;
    }
    if (ticker.endsWith("-TIE")) entry.draw = side;
    else entry.team.push(side);
    entry.updatedAt = str(m["updated_time"]) ?? entry.updatedAt;
    entry.volume += num(m["volume_fp"]) ?? 0;
  }
  const out: RawVenueGame[] = [];
  for (const [event, g] of byEvent) {
    if (!g.ok || g.team.length !== 2) continue;
    const [a, b] = g.team as [RawSide, RawSide];
    out.push({
      venue: "kalshi",
      id: event,
      title: `${a.label} v ${b.label}`,
      url: `https://kalshi.com/markets/${series.toLowerCase()}`,
      startUtc: null,
      dateEastern: kalshiEventDate(event),
      teams: [a, b],
      draw: g.draw,
      liquidityUsd: null,
      volumeUsd: g.volume > 0 ? g.volume : null,
      updatedAt: g.updatedAt,
      live: false,
      acceptingOrders: true,
    });
  }
  return out;
}

/** Club words that are not the club's name ("Sevilla FC", "SS Lazio"). */
const CLUB_WORDS = new Set([
  "fc",
  "afc",
  "cf",
  "sc",
  "ss",
  "ssc",
  "ac",
  "as",
  "us",
  "cd",
  "ud",
  "rc",
  "rcd",
  "calcio",
  "club",
]);

function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\(w\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length > 0 && !CLUB_WORDS.has(w));
}

/** Whether `short` is the start of `long` (a city or school, "Los Angeles
 *  L" where a one-letter last word stands for the next word's initial) or
 *  its end (a nickname). Never the middle: "Illinois" is not "Northern
 *  Illinois Huskies". */
function startsOrEnds(short: readonly string[], long: readonly string[]): boolean {
  if (short.length === 0 || short.length > long.length) return false;
  const fitsAt = (start: number) =>
    short.every((w, i) => {
      const l = long[start + i] ?? "";
      return i === short.length - 1 && w.length === 1 ? l.startsWith(w) : l === w;
    });
  return fitsAt(0) || fitsAt(long.length - short.length);
}

/** A venue's name for a team fits Mantua's name for it. At least one word
 *  of three letters or more must be shared, so "LA" alone fits nothing. */
export function venueNameFits(ours: string, venue: string): boolean {
  const a = words(ours);
  const b = words(venue);
  if (!a.some((w) => w.length >= 3 && b.includes(w))) return false;
  return startsOrEnds(b, a) || startsOrEnds(a, b);
}

export interface ScheduleGameRef {
  homeTeam: string;
  awayTeam: string;
  startsAt: Date;
}

const START_TOLERANCE_MS = 3 * 3_600_000;

/** The venue game whose two teams fit this game's two, at its time, as a
 *  VenueGame with home and away set; null when none fits. */
export function matchScheduleVenueGame(
  game: ScheduleGameRef,
  raws: readonly RawVenueGame[],
): VenueGame | null {
  const t = game.startsAt.getTime();
  const date = easternDate(game.startsAt);
  let best: { g: VenueGame; distance: number } | null = null;
  for (const r of raws) {
    if (r.startUtc !== null) {
      if (Math.abs(Date.parse(r.startUtc) - t) > START_TOLERANCE_MS) continue;
    } else if (r.dateEastern !== date) continue;
    const [a, b] = r.teams;
    const aHome = venueNameFits(game.homeTeam, a.label) && venueNameFits(game.awayTeam, b.label);
    const bHome = venueNameFits(game.homeTeam, b.label) && venueNameFits(game.awayTeam, a.label);
    // Both ways round fits: the names cannot tell the sides apart.
    if (aHome === bHome) continue;
    const home = aHome ? a : b;
    const away = aHome ? b : a;
    const g: VenueGame = {
      venue: r.venue,
      id: r.id,
      title: r.title,
      url: r.url,
      gameStartUtc: r.startUtc,
      gameDateEastern: r.dateEastern,
      homeLabel: home.label,
      awayLabel: away.label,
      homeBps: home.bps,
      awayBps: away.bps,
      homeBidBps: home.bidBps,
      homeAskBps: home.askBps,
      awayBidBps: away.bidBps,
      awayAskBps: away.askBps,
      // A Polymarket two-way game quotes one book, on its first team.
      bookSide: r.bookOnFirst ? (aHome ? "home" : "away") : "both",
      liquidityUsd: r.liquidityUsd,
      volumeUsd: r.volumeUsd,
      updatedAt: r.updatedAt,
      live: r.live,
      acceptingOrders: r.acceptingOrders,
      spread: null,
      total: null,
      sideKeys: {
        home: home.historyKey ?? null,
        away: away.historyKey ?? null,
        draw: r.draw?.historyKey ?? null,
      },
      ...(r.draw
        ? { drawBps: r.draw.bps, drawBidBps: r.draw.bidBps, drawAskBps: r.draw.askBps }
        : {}),
    };
    const distance = r.startUtc === null ? 0 : Math.abs(Date.parse(r.startUtc) - t);
    if (!best || distance < best.distance) best = { g, distance };
  }
  return best?.g ?? null;
}
