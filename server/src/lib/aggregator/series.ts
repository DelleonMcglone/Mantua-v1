/**
 * Market aggregator — price history in one shape. Each platform returns its
 * own: Polymarket `{ t, p }` per outcome token, Kalshi hourly candlesticks
 * per team market, Mantua stored pool captures per market. All three
 * become `{ t: ISO, price: 0..1 }` for the SAME team, oldest first, so they
 * overlay on one chart and export as one CSV a trader can backtest on.
 *
 * Nothing is interpolated or filled: a platform's series holds only the
 * points that platform returned. Pure.
 */
import { PLATFORM_LABEL, type PlatformSeries, type SeriesPoint } from "./types.ts";

type Json = Record<string, unknown>;

const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

export const MAX_SERIES_POINTS = 2_000;

/** Valid, de-duplicated, oldest first, capped to the most recent points. */
export function tidySeries(points: readonly { ms: number; price: number }[]): SeriesPoint[] {
  const byTime = new Map<number, number>();
  for (const p of points) {
    if (!Number.isFinite(p.ms) || p.ms <= 0) continue;
    if (!Number.isFinite(p.price) || p.price < 0 || p.price > 1) continue;
    byTime.set(p.ms, p.price); // a later reading of the same instant wins
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(-MAX_SERIES_POINTS)
    .map(([ms, price]) => ({
      t: new Date(ms).toISOString(),
      price: Math.round(price * 10_000) / 10_000,
    }));
}

/**
 * Polymarket `prices-history`: `{ history: [{ t: unix seconds, p }] }` for
 * the team's own outcome token (no flip needed).
 */
export function normalisePolymarketHistory(body: unknown): SeriesPoint[] {
  const b = body as { history?: unknown; data?: unknown } | null;
  // The data API's `data: [{timestamp, price}]`; the retired CLOB endpoint's
  // `history: [{t, p}]` is still read, for stored bodies and tests.
  const rows = Array.isArray(b?.data) ? b.data : Array.isArray(b?.history) ? b.history : null;
  if (!rows) return [];
  const out: { ms: number; price: number }[] = [];
  for (const h of rows as Json[]) {
    const t = num(h["timestamp"]) ?? num(h["t"]);
    const p = num(h["price"]) ?? num(h["p"]);
    if (t !== null && p !== null) out.push({ ms: t * 1000, price: p });
  }
  return tidySeries(out);
}

/** A candle's bid and ask further apart than this is a placeholder, not a price. */
const MAX_BOOK_WIDTH = 0.1;

/**
 * Kalshi candlesticks for the team's own market. A candle's price is its
 * last trade (`price.close_dollars`); a candle with no trade uses the mid
 * of its closing yes bid and ask when that book is tight, else it is
 * skipped. The timestamp is the candle's end.
 */
export function normaliseKalshiCandles(body: unknown): SeriesPoint[] {
  const candles = (body as { candlesticks?: unknown } | null)?.candlesticks;
  if (!Array.isArray(candles)) return [];
  const out: { ms: number; price: number }[] = [];
  for (const c of candles as Json[]) {
    const end = num(c["end_period_ts"]);
    if (end === null) continue;
    const close = num((c["price"] as Json | undefined)?.["close_dollars"]);
    if (close !== null) {
      out.push({ ms: end * 1000, price: close });
      continue;
    }
    const bid = num((c["yes_bid"] as Json | undefined)?.["close_dollars"]);
    const ask = num((c["yes_ask"] as Json | undefined)?.["close_dollars"]);
    if (bid !== null && ask !== null && ask > 0 && ask - bid <= MAX_BOOK_WIDTH) {
      out.push({ ms: end * 1000, price: (bid + ask) / 2 });
    }
  }
  return tidySeries(out);
}

/** Mantua's stored pool captures for the team's own market (any order in). */
export function normaliseMantuaPrices(
  rows: readonly { impliedProbability: string; capturedAt: Date }[],
): SeriesPoint[] {
  return tidySeries(
    rows.map((r) => ({ ms: r.capturedAt.getTime(), price: Number(r.impliedProbability) })),
  );
}

/** A cell that cannot break out of its column or start a spreadsheet formula. */
function csvCell(v: string): string {
  const safe = v.replace(/[\r\n]+/g, " ").replace(/^[=+\-@\t]+/, "");
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const CSV_HEADER = "timestamp,platform,team,price";

/**
 * Every platform's points in one long table, ordered by time then platform:
 * `timestamp,platform,team,price`. A platform with no series adds no rows;
 * the JSON response says why.
 */
export function seriesToCsv(team: string, series: readonly PlatformSeries[]): string {
  const rows: { t: string; platform: string; price: number }[] = [];
  for (const s of series) {
    if (s.status !== "ok") continue;
    for (const p of s.points) rows.push({ t: p.t, platform: s.platform, price: p.price });
  }
  rows.sort((a, b) => (a.t === b.t ? a.platform.localeCompare(b.platform) : a.t < b.t ? -1 : 1));
  const lines = rows.map((r) => `${r.t},${r.platform},${csvCell(team)},${String(r.price)}`);
  return `${[CSV_HEADER, ...lines].join("\n")}\n`;
}

/** First, last, low and high of a series, for a tool result that should not carry every point. */
export function seriesSummary(s: PlatformSeries): Record<string, unknown> {
  if (s.status !== "ok") return { platform: s.platform, status: s.status, note: s.note };
  const prices = s.points.map((p) => p.price);
  const first = s.points.at(0);
  const last = s.points.at(-1);
  return {
    platform: s.platform,
    label: PLATFORM_LABEL[s.platform],
    status: "ok",
    points: s.points.length,
    basis: s.basis,
    ...(first && last
      ? {
          from: first.t,
          to: last.t,
          firstPrice: first.price,
          lastPrice: last.price,
          low: Math.min(...prices),
          high: Math.max(...prices),
        }
      : {}),
  };
}
