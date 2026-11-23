/**
 * Task 026 — what drove a drawdown. The P&L lost from the peak to the low
 * point is split into the Task 025 attribution parts of the trades
 * closed in that window, by their part (luck, execution, …) and by any
 * grouping of their report cards (signal, call type, …), and the change
 * in unrealized P&L of open positions as one more part. The pieces add up
 * to the loss exactly; each share is of the loss. Pure.
 */

import { labelOf, type Grouping } from "../attribution/aggregate.ts";
import { reportCard } from "../attribution/card.ts";
import { attribute, PART_NAMES, total } from "../attribution/identity.ts";
import type { Trade } from "../attribution/types.ts";
import { num, type Micro } from "../pnl/dec.ts";
import type { Episode } from "./drawdown.ts";

const share = (x: Micro, of: Micro): number =>
  of === 0n ? 0 : Math.round((Number(x) / Number(of)) * 1000) / 1000;

/**
 * @param e the drawdown episode
 * @param trades every trade (Task 025), of which those closed after the peak and by the low point count
 * @param groupBy a grouping of the trades
 * @param tolerance the execution tolerance for the report cards
 */
export function drivers(
  e: Episode,
  trades: readonly Trade[],
  groupBy: Grouping,
  tolerance: number,
) {
  const mine = trades.filter((t) => t.closedAt > e.peakAt && t.closedAt <= e.troughAt);
  const a = total(mine.map(attribute));
  const loss = e.depthUsd;
  const unrealized = loss - a.realized;
  const parts = [
    ...PART_NAMES.map((k) => ({ part: k, usd: a[k] })),
    { part: "unrealized (open positions)", usd: unrealized },
  ].filter((p) => p.usd !== 0n);
  const groups = [...new Set(mine.map((t) => labelOf(t, reportCard(t, tolerance), groupBy)))].map(
    (g) => {
      const of = mine.filter((t) => labelOf(t, reportCard(t, tolerance), groupBy) === g);
      const r = of.reduce((s, t) => s + t.parts.total, 0n);
      return { group: g, trades: of.length, usd: num(r), shareOfLoss: share(r, loss) };
    },
  );
  return {
    lossUsd: num(loss),
    /** Sums to the loss exactly. */
    parts: parts.map((p) => ({ part: p.part, usd: num(p.usd), shareOfLoss: share(p.usd, loss) })),
    by: { grouping: groupBy, groups: groups.sort((x, y) => x.usd - y.usd) },
    positions: [...new Set(mine.map((t) => t.contractId))],
    trades: mine.map((t) => t.id),
  };
}
