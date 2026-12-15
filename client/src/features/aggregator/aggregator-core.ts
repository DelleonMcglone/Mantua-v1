/**
 * Market aggregator (beta iteration 1) — the wire shapes of
 * `GET /api/markets/aggregate` and its history read (mirrors
 * `server/src/lib/aggregator/types.ts`), the labels the comparison table
 * shows, and the overlay chart's geometry. No React, no `@/` imports, so it
 * runs under node:test.
 */

export type Platform = "mantua" | "polymarket" | "kalshi";
/** D-183 — "draw" is a soccer game's Draw. */
export type Side = "home" | "away" | "draw";

export interface FeeSummary {
  rule: string;
  sources: string[];
  scheduleVersion: number | null;
  /** False: the rates in `rule` were not read first-hand from the platform's fee document. */
  ratesConfirmed: boolean;
  /** The document the rates came from, when the schedule names one. */
  rateSource: string | null;
  caveat: string | null;
}

export type StakeCost =
  | {
      available: true;
      stakeUsd: number;
      contracts: number;
      priceUsed: number;
      priceBasis: "ask" | "quoted price" | "pool quote";
      notionalUsd: number;
      feeUsd: number;
      totalUsd: number;
      effectivePrice: number;
      note: string;
    }
  | { available: false; reason: string };

export interface PlatformVolume {
  value: number;
  unit: "usd" | "contracts";
  window: "24h" | "all time";
}

export interface PlatformMarketOk {
  platform: Platform;
  label: string;
  status: "ok";
  marketTitle: string;
  marketId: string;
  url: string;
  priceBps: number | null;
  priceBasis: string;
  bidBps: number | null;
  askBps: number | null;
  spreadBps: number | null;
  liquidityUsd: number | null;
  volume: PlatformVolume | null;
  /** What `url` opens: this market, or the platform's list of games. */
  urlKind: "market" | "listing";
  /** When the price was read from the platform or captured from Mantua's pool. */
  priceAsOf: string | null;
  priceAsOfBasis: "read" | "capture";
  live: boolean;
  fee: FeeSummary;
  cost: StakeCost;
  notes: string[];
}

export type PlatformMarket =
  | PlatformMarketOk
  | { platform: Platform; label: string; status: "no_market" | "unavailable"; note: string };

export interface GameComparison {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  team: string;
  opponent: string;
  side: Side;
  sideReason: string;
  platforms: PlatformMarket[];
  historyPath: string;
  /** D-183 — the game's league; absent on the NFL. */
  league?: string;
  /** D-183 — the search that prices this game's Draw (soccer only). */
  drawQuery?: string;
  /** D-183 — the search that prices a team, from the Draw's result. */
  teamQuery?: string;
  /** D-183 — the game's start, unix seconds, to open it on its league page. */
  startsAtSec?: number;
}

export type AggregateResult =
  | {
      status: "ok";
      query: string;
      league: string;
      stakeUsd: number;
      checkedAt: string;
      results: GameComparison[];
      notes: string[];
    }
  | { status: "no_match"; query: string; league: string; note: string };

export interface SeriesPoint {
  t: string;
  price: number;
}

export type PlatformSeries =
  | {
      platform: Platform;
      label: string;
      status: "ok";
      basis: string;
      source: string;
      points: SeriesPoint[];
    }
  | { platform: Platform; label: string; status: "no_market" | "unavailable"; note: string };

export interface HistoryResult {
  status: "ok";
  providerEventId: string;
  matchup: string;
  team: string;
  side: Side;
  checkedAt: string;
  series: PlatformSeries[];
  notes: string[];
}

// ── request paths ───────────────────────────────────────────────────────────

export const DEFAULT_STAKE_USD = 100;
export const MIN_STAKE_USD = 1;
export const MAX_STAKE_USD = 10_000;
export const MIN_QUERY_CHARS = 2;

/** Whole dollars inside the server's bounds; anything else is the default. */
export function parseStake(input: string): number {
  const n = Number(input.trim());
  if (!Number.isFinite(n)) return DEFAULT_STAKE_USD;
  return Math.min(MAX_STAKE_USD, Math.max(MIN_STAKE_USD, Math.round(n)));
}

export function aggregatePath(query: string, stakeUsd: number, league?: string): string {
  return `/api/markets/aggregate?q=${encodeURIComponent(query.trim())}&stake=${String(stakeUsd)}${
    league ? `&league=${encodeURIComponent(league)}` : ""
  }`;
}

/** The search that prices the other side of a result: the other team, or
 *  from the Draw, the home team. */
export function otherSideQuery(g: Pick<GameComparison, "team" | "opponent" | "teamQuery">): string {
  return g.teamQuery ?? flippedQuery(g);
}

/** The outcome a result's side opens on its market page. */
export const outcomeOf = (side: Side): 0 | 1 | 2 => (side === "home" ? 0 : side === "away" ? 1 : 2);

/** The search that prices the other team of a result (the team named first sets the side). */
export function flippedQuery(g: Pick<GameComparison, "team" | "opponent">): string {
  return `${g.opponent} ${g.team}`;
}

// ── labels ──────────────────────────────────────────────────────────────────

export const UNAVAILABLE = "unavailable";

/** 6100 → "61¢"; 6150 → "61.5¢"; null → "unavailable". */
export function cents(bps: number | null): string {
  if (bps === null) return UNAVAILABLE;
  const c = bps / 100;
  return `${Number.isInteger(c) ? String(c) : c.toFixed(1)}¢`;
}

/** A 0..1 price → "61.7¢". */
export function priceCents(price: number): string {
  return `${(price * 100).toFixed(1).replace(/\.0$/, "")}¢`;
}

export function usd(n: number | null, digits = 2): string {
  if (n === null) return UNAVAILABLE;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function bookLabel(p: PlatformMarketOk): string {
  if (p.platform === "mantua") return "pool, no book";
  if (p.bidBps === null && p.askBps === null) return UNAVAILABLE;
  const spread = p.spreadBps === null ? "" : ` (${cents(p.spreadBps)} wide)`;
  return `${cents(p.bidBps)} / ${cents(p.askBps)}${spread}`;
}

export function volumeLabel(v: PlatformVolume | null): string {
  if (v === null) return UNAVAILABLE;
  const amount =
    v.unit === "usd" ? usd(v.value, 0) : `${Math.round(v.value).toLocaleString("en-US")} contracts`;
  return `${amount} (${v.window})`;
}

/** "$1.95 fee, $101.31 total" or why it could not be worked. */
export function costLabel(
  c: StakeCost,
): { fee: string; total: string; perContract: string } | null {
  if (!c.available) return null;
  return {
    fee: usd(c.feeUsd, c.feeUsd > 0 && c.feeUsd < 0.01 ? 4 : 2),
    total: usd(c.totalUsd),
    perContract: priceCents(c.effectivePrice),
  };
}

/**
 * The line under a platform's name: when its price was read (Polymarket,
 * Kalshi) or captured (Mantua's pool). Never a platform's own "record
 * updated" stamp, which on Kalshi can be days older than a live price.
 */
export function priceTimeLabel(
  p: Pick<PlatformMarketOk, "priceAsOf" | "priceAsOfBasis">,
  nowMs: number,
): string {
  const what = p.priceAsOfBasis === "capture" ? "price captured" : "price read";
  return p.priceAsOf === null
    ? `${what}: time ${UNAVAILABLE}`
    : `${what} ${ago(p.priceAsOf, nowMs)}`;
}

/**
 * The documents to link under a fee. When the schedule names the document
 * its rates came from, that one, shown with its path (a bare host would
 * hide which document); otherwise the first two web sources by host.
 */
export function feeSourceLinks(fee: FeeSummary): { href: string; text: string }[] {
  const label = (s: string, withPath: boolean): string => {
    try {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\./, "");
      return withPath ? `${host}${u.pathname.replace(/\/$/, "")}` : host;
    } catch {
      return s;
    }
  };
  if (fee.rateSource?.startsWith("https://")) {
    return [{ href: fee.rateSource, text: label(fee.rateSource, true) }];
  }
  return fee.sources
    .filter((s) => s.startsWith("https://"))
    .slice(0, 2)
    .map((s) => ({ href: s, text: label(s, false) }));
}

/** The link to a platform's market, named for what it opens. */
export function marketLinkLabel(
  p: Pick<PlatformMarketOk, "label" | "urlKind">,
  leagueName = "NFL",
): string {
  return p.urlKind === "listing" ? `${p.label}'s ${leagueName} games` : `Open on ${p.label}`;
}

/** "2 min ago", "3 h ago", "5 d ago"; null in → "unavailable". */
export function ago(iso: string | null, nowMs: number): string {
  if (iso === null) return UNAVAILABLE;
  const ms = nowMs - Date.parse(iso);
  if (!Number.isFinite(ms)) return UNAVAILABLE;
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${String(min)} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${String(h)} h ago`;
  return `${String(Math.round(h / 24))} d ago`;
}

// ── the overlay chart ───────────────────────────────────────────────────────

/** Colour follows the platform, never its position in a response. */
export const PLATFORM_COLOR: Record<Platform, string> = {
  mantua: "var(--accent)",
  polymarket: "var(--agent)",
  kalshi: "var(--amber)",
};

/** What `chartGeometry` needs of a series: a key, a label and its observed points.
 *  Generic over the key so the research charts (Task 116) draw from the same geometry. */
export type ChartSeries<P extends string = Platform> =
  | { platform: P; label: string; status: "ok"; points: SeriesPoint[] }
  | { platform: P; status: "no_market" | "unavailable" };

export interface ChartLine<P extends string = Platform> {
  platform: P;
  label: string;
  /** SVG polyline points. */
  path: string;
  /** A lone point cannot draw a line: its position, for a dot. */
  dot: { x: number; y: number } | null;
  last: SeriesPoint;
  ms: number[];
  prices: number[];
}

export interface ChartGeometry<P extends string = Platform> {
  lines: ChartLine<P>[];
  t0: number;
  t1: number;
  /** The y-axis range, 0..1, padded around the data. */
  lo: number;
  hi: number;
}

const MIN_RANGE = 0.04;

/**
 * One time axis and one price axis for every platform's series. The price
 * axis is zoomed to the data (padded, at least four cents tall) because
 * platforms differ by a cent or two; its range is labelled on the chart.
 * Null when no platform returned a point.
 */
export function chartGeometry<P extends string = Platform>(
  series: readonly ChartSeries<P>[],
  width: number,
  height: number,
): ChartGeometry<P> | null {
  const ok = series.filter(
    (s): s is Extract<ChartSeries<P>, { status: "ok" }> => s.status === "ok" && s.points.length > 0,
  );
  if (ok.length === 0) return null;
  const allMs = ok.flatMap((s) => s.points.map((p) => Date.parse(p.t)));
  const allPrices = ok.flatMap((s) => s.points.map((p) => p.price));
  const t0 = Math.min(...allMs);
  const t1 = Math.max(...allMs);
  let lo = Math.min(...allPrices);
  let hi = Math.max(...allPrices);
  const pad = Math.max((hi - lo) * 0.1, (MIN_RANGE - (hi - lo)) / 2, 0.005);
  lo = Math.max(0, Math.floor((lo - pad) * 100) / 100);
  hi = Math.min(1, Math.ceil((hi + pad) * 100) / 100);
  const span = Math.max(1, t1 - t0);
  const x = (ms: number): number => ((ms - t0) / span) * width;
  const y = (price: number): number => height - ((price - lo) / (hi - lo)) * height;
  const lines = ok.map((s): ChartLine<P> => {
    const ms = s.points.map((p) => Date.parse(p.t));
    const prices = s.points.map((p) => p.price);
    const first = s.points[0];
    return {
      platform: s.platform,
      label: s.label,
      path: s.points
        .map((p, i) => `${x(ms[i] ?? t0).toFixed(1)},${y(p.price).toFixed(1)}`)
        .join(" "),
      dot:
        s.points.length === 1
          ? { x: t1 === t0 ? width / 2 : x(ms[0] ?? t0), y: y(first.price) }
          : null,
      last: s.points.at(-1) ?? first,
      ms,
      prices,
    };
  });
  return { lines, t0, t1, lo, hi };
}

/** Each platform's latest price at or before `ms` (null before its first point). */
export function valuesAt<P extends string = Platform>(
  g: ChartGeometry<P>,
  ms: number,
): { platform: P; label: string; price: number | null }[] {
  return g.lines.map((l) => {
    let price: number | null = null;
    for (let i = 0; i < l.ms.length; i++) {
      if ((l.ms[i] ?? Infinity) > ms) break;
      price = l.prices[i] ?? null;
    }
    return { platform: l.platform, label: l.label, price };
  });
}
