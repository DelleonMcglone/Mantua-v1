/**
 * Task 118 — a portfolio's exposure from `mantua_get_portfolio` (the agent
 * wallet's real positions) and `mantua_get_paper_portfolio` (simulated
 * ones). One chart per result, titled real or simulated: the two are
 * never added together. A position without a price is listed as unpriced
 * and left out of the shares. Shares are arithmetic on the values shown;
 * no correlation or risk figure is inferred, and no P&L history is drawn
 * because neither result carries one.
 */
import { arr, num, ok, rec, str } from "./guards.ts";
import type { Adapter } from "./visualization-types.ts";
import type { ExposureRow, PortfolioExposure } from "./visualization-types-p1.ts";

/** Most positions one chart lists, largest first. */
export const MAX_EXPOSURE_ROWS = 8;
/** How many paper positions the tool returns at most, of every status. */
export const PAPER_READ_LIMIT = 40;

const value = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 ? n : null;
};

/**
 * @param rows every open position, priced or not
 * @param simulated true for the paper portfolio
 * @returns the chart, or nothing when no position has a value
 */
export function exposure(
  rows: ExposureRow[],
  simulated: boolean,
  extraNotes: string[] = [],
): PortfolioExposure[] {
  const priced = rows.filter((r): r is ExposureRow & { valueUsd: number } => r.valueUsd !== null);
  const total = priced.reduce((s, r) => s + r.valueUsd, 0);
  if (total <= 0) return [];
  const sorted = [...rows].sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  const top = priced.reduce((a, b) => (b.valueUsd > a.valueUsd ? b : a));
  const byEvent = new Map<string, { value: number; positions: number }>();
  for (const r of priced) {
    if (r.eventId === null) continue;
    const e = byEvent.get(r.eventId) ?? { value: 0, positions: 0 };
    byEvent.set(r.eventId, { value: e.value + r.valueUsd, positions: e.positions + 1 });
  }
  const events = [...byEvent.values()].sort((a, b) => b.value - a.value);
  const what = simulated ? "Paper portfolio (simulated)" : "Agent wallet";
  return [
    {
      kind: "portfolio_exposure",
      // The values are part of the id: a read after a trade is another chart,
      // an identical read is the same one.
      id: `portfolio_exposure:${simulated ? "paper" : "real"}:${rows
        .map((r) => `${r.id}=${String(r.valueUsd)}`)
        .sort()
        .join(",")}`,
      title: `${what}: open positions by value`,
      simulated,
      rows: sorted.slice(0, MAX_EXPOSURE_ROWS),
      totalUsd: Math.round(total * 100) / 100,
      largestPosition: { label: top.label, share: top.valueUsd / total },
      // Only when one game holds several positions: otherwise it repeats the line above.
      largestEvent:
        events.length > 1 && events[0] && events[0].positions > 1
          ? { share: events[0].value / total, positions: events[0].positions }
          : null,
      unpriced: rows.length - priced.length,
      source: simulated ? "Mantua paper portfolio" : "Agent wallet positions",
      asOf: null,
      notes: [
        simulated
          ? "Simulated: virtual money, no USDC moved. Never added to the agent wallet's real positions."
          : "Real positions in the agent wallet. Paper trades are shown apart.",
        "Shares are of the priced positions' current value. They say how concentrated the money is, not how risky it is.",
        ...(rows.length > MAX_EXPOSURE_ROWS
          ? [`The ${String(MAX_EXPOSURE_ROWS)} largest of ${String(rows.length)} positions.`]
          : []),
        ...extraNotes,
      ],
    },
  ];
}

/** `mantua_get_portfolio` → the agent wallet's real positions. */
export const portfolioAdapter: Adapter = (data) => {
  const d = rec(data);
  if (!d) return [];
  const all = arr(d["marketPositions"]).flatMap((raw) => {
    const p = rec(raw);
    return p && str(p["marketId"]) && str(p["label"]) ? [p] : [];
  });
  // "Open positions" means positions in open markets; tokens left in a
  // frozen or resolved market are counted, not charted.
  const closed = all.filter((p) => p["state"] !== "OPEN").length;
  const rows = all.flatMap((p): ExposureRow[] => {
    const id = str(p["marketId"]);
    const label = str(p["label"]);
    if (!id || !label || p["state"] !== "OPEN") return [];
    const side = p["side"] === "no" ? "no" : "yes";
    return [
      {
        // A wallet can hold both sides of one market: the side is part of the id.
        id: `${id}:${side}`,
        label: side === "no" ? `${label} (NO)` : label,
        eventId: str(p["providerEventId"]),
        valueUsd: value(p["valueUsd"]),
        pnlUsd: num(p["pnlUsd"]),
      },
    ];
  });
  return exposure(
    rows,
    false,
    closed > 0
      ? [
          `${String(closed)} position${closed === 1 ? "" : "s"} in markets that are no longer open ${closed === 1 ? "is" : "are"} not shown.`,
        ]
      : [],
  );
};

/** `mantua_get_paper_portfolio` → the simulated open positions. */
export const paperPortfolioAdapter: Adapter = (data) => {
  const d = rec(data);
  if (!d || (d["status"] !== undefined && !ok(d))) return [];
  const rows = arr(d["positions"]).flatMap((raw): ExposureRow[] => {
    const p = rec(raw);
    const id = str(p?.["id"]);
    const label = str(p?.["outcomeLabel"]);
    if (!p || !id || !label || p["status"] !== "open") return [];
    return [
      {
        id,
        label,
        eventId: str(p["providerEventId"]),
        valueUsd: value(p["markValueUsdc"]),
        pnlUsd: num(p["unrealizedPnlUsdc"]),
      },
    ];
  });
  const read = arr(d["positions"]).length;
  return exposure(
    rows,
    true,
    read >= PAPER_READ_LIMIT
      ? [
          `Only the ${String(PAPER_READ_LIMIT)} most recent paper positions were read; older open ones may be missing.`,
        ]
      : [],
  );
};
