/**
 * Task 012 (D-164) — the quality-flag counts for the coverage report: each
 * top-of-book row's flags (`bookFlags`), mid jumps with no trade between
 * (`jumpsWithoutTrades`), and, per market, whether the two outcome tokens'
 * latest mids sum to about 1 (`pairSumFlag`). Pure.
 */

import { bookFlags, jumpsWithoutTrades, pairSumFlag, type TopLike } from "./quality.ts";
import { roundP } from "./units.ts";

export const QUALITY_KEYS = [
  "crossed_book",
  "extreme_spread",
  "empty_book",
  "one_sided_book",
  "out_of_range",
  "jump_without_trade",
  "pair_sum_off",
] as const;
export type QualityCounts = Record<(typeof QUALITY_KEYS)[number], number>;

/**
 * Count quality flags.
 * @param tops the day's top rows with their contract ids
 * @param trades the day's trades (contract id, receive time)
 * @param marketOf contract id → market id, for the pair check
 */
export function qualityCounts(
  tops: readonly (TopLike & { contractId: string })[],
  trades: readonly { contractId: string; receivedAt: number }[],
  marketOf: ReadonlyMap<string, string>,
): QualityCounts {
  const q = Object.fromEntries(QUALITY_KEYS.map((k) => [k, 0])) as QualityCounts;
  const byContract = new Map<string, (TopLike & { contractId: string })[]>();
  for (const t of [...tops].sort((a, b) => a.receivedAt - b.receivedAt)) {
    for (const f of bookFlags(t)) q[f as keyof QualityCounts] += 1;
    byContract.set(t.contractId, [...(byContract.get(t.contractId) ?? []), t]);
  }
  const lastMid = new Map<string, number | null>();
  for (const [id, ts] of byContract) {
    const times = trades.filter((x) => x.contractId === id).map((x) => x.receivedAt);
    q.jump_without_trade += jumpsWithoutTrades(ts, times).length;
    const last = ts.at(-1);
    lastMid.set(
      id,
      last && last.bestBid !== null && last.bestAsk !== null
        ? roundP((last.bestBid + last.bestAsk) / 2)
        : null,
    );
  }
  const byMarket = new Map<string, (number | null)[]>();
  for (const [id, mid] of lastMid) {
    const m = marketOf.get(id);
    if (m !== undefined) byMarket.set(m, [...(byMarket.get(m) ?? []), mid]);
  }
  for (const mids of byMarket.values()) {
    if (mids.length === 2 && pairSumFlag(mids[0] ?? null, mids[1] ?? null)) q.pair_sum_off += 1;
  }
  return q;
}
