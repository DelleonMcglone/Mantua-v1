/**
 * Task 016 — the break-even edge (hurdle): the smallest gap between the
 * payout probability and the price at which net EV is above zero.
 *
 *  - Over the fill price, the hurdle is (fees + delay + other) per
 *    contract; it depends on the venue's schedule, the price level and the
 *    size (through fee rounding), not on any one book. `hurdleTable`
 *    tabulates it per price level and size.
 *  - Over the mid, a book's spread and impact are added: that is the
 *    per-result note in `ev/net.ts`.
 * Fees come from the schedule in force at as_of. Pure.
 */

import { fillFee } from "./fees.ts";
import { paramsFor, scheduleAt, type FeeVersion } from "./schedule.ts";

export const HURDLE_PRICES = Array.from({ length: 19 }, (_, k) => Math.round((k + 1) * 5) / 100);
export const HURDLE_SIZES = [5, 100, 1000] as const;
const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

export interface HurdleRow {
  price: number;
  size: number;
  feePerContract: number;
  delayPerContract: number;
  otherPerContract: number;
  /** The edge over the fill price needed for net EV > 0, in probability. */
  hurdle: number;
}

/**
 * @param versions the venue's fee schedule versions
 * @param feeType the fee type priced (e.g. the venue's sports schedule)
 * @param asOf unix ms
 * @param delayPerContract the expected delay cost per contract (0 when not measured)
 * @param prices the price levels
 * @param sizes the order sizes
 * @returns the rows, or the reason the venue cannot be priced at as_of
 */
export function hurdleTable(
  versions: readonly FeeVersion[],
  feeType: string,
  asOf: number,
  delayPerContract = 0,
  prices: readonly number[] = HURDLE_PRICES,
  sizes: readonly number[] = HURDLE_SIZES,
): { ok: true; version: number; rows: HurdleRow[] } | { ok: false; reason: string } {
  const v = scheduleAt(versions, asOf);
  if (!v) return { ok: false, reason: "no fee schedule in force at as_of" };
  const p = paramsFor(v, feeType);
  if (!p.ok) return { ok: false, reason: p.reason };
  const otherUsd = v.other
    .filter((o) => o.scope === "per_trade")
    .reduce((a, o) => a + (o.usd ?? 0), 0);
  const rows = prices.flatMap((price) =>
    sizes.map((size) => {
      const fee = r5(fillFee(p.params, size, price, "taker") / size);
      const other = r5(otherUsd / size);
      return {
        price,
        size,
        feePerContract: fee,
        delayPerContract,
        otherPerContract: other,
        hurdle: r5(fee + delayPerContract + other),
      };
    }),
  );
  return { ok: true, version: v.version, rows };
}

/**
 * The table as Markdown: one row per price level, hurdle in points per size.
 * @param venue the venue
 * @param rows the hurdle rows
 */
export function renderHurdle(venue: string, rows: readonly HurdleRow[]): string {
  const sizes = [...new Set(rows.map((r) => r.size))];
  const prices = [...new Set(rows.map((r) => r.price))];
  const pts = (x: number) => (x * 100).toFixed(2);
  return [
    `| ${venue}: price | ${sizes.map((s) => `${String(s)} contracts`).join(" | ")} |`,
    `| --- | ${sizes.map(() => "---").join(" | ")} |`,
    ...prices.map(
      (p) =>
        `| ${p.toFixed(2)} | ${sizes.map((s) => pts(rows.find((r) => r.price === p && r.size === s)?.hurdle ?? NaN)).join(" | ")} |`,
    ),
  ].join("\n");
}

/**
 * The hurdle against the price level as an SVG line chart (points of edge
 * needed; one line per size).
 * @param title the chart title
 * @param rows the hurdle rows
 */
export function hurdleSvg(title: string, rows: readonly HurdleRow[]): string {
  const sizes = [...new Set(rows.map((r) => r.size))];
  const max = Math.max(...rows.map((r) => r.hurdle), 0.001) * 100;
  const x = (p: number) => 50 + p * 500;
  const y = (h: number) => 250 - ((h * 100) / max) * 200;
  const lines = sizes.map((s, k) => {
    const pts = rows
      .filter((r) => r.size === s)
      .map((r) => `${x(r.price).toFixed(1)},${y(r.hurdle).toFixed(1)}`);
    return `<polyline fill="none" stroke="${["#1f77b4", "#d62728", "#2ca02c"][k % 3] ?? "#333"}" stroke-width="2" points="${pts.join(" ")}"><title>${String(s)} contracts</title></polyline>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300" role="img" aria-label="${title}">`,
    `<text x="300" y="20" text-anchor="middle" font-size="13">${title}</text>`,
    `<line x1="50" y1="250" x2="550" y2="250" stroke="#333"/><line x1="50" y1="50" x2="50" y2="250" stroke="#333"/>`,
    `<text x="300" y="290" text-anchor="middle" font-size="11">price level</text>`,
    `<text x="45" y="55" text-anchor="end" font-size="11">${max.toFixed(2)}</text><text x="45" y="250" text-anchor="end" font-size="11">0</text>`,
    `<text x="50" y="265" font-size="10">0</text><text x="550" y="265" text-anchor="end" font-size="10">1</text>`,
    ...lines,
    `</svg>`,
  ].join("\n");
}
