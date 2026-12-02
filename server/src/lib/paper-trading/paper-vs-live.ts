/**
 * Task 027 — the paper-vs-live gap, ready for when live execution
 * exists. Each live fill is matched with the nearest unmatched paper fill
 * on the same contract and side, in the same size bucket, within the
 * window. The gap per contract is what live paid over paper (price and
 * fee; the reverse for a sell): positive means paper was better than
 * live, so paper results overstate. With no live fills it says so and
 * measures nothing. Pure.
 */

import { num, ZERO, type Micro } from "../pnl/dec.ts";
import { sizeBucket } from "./optimism.ts";

export interface ComparableFill {
  contractId: string;
  side: "buy" | "sell";
  at: number;
  quantity: Micro;
  price: Micro;
  fee: Micro;
  kind: string;
}

/** Ten minutes. */
export const MATCH_WINDOW_MS = 600_000;

/**
 * @param paper live-paper fills (never replay)
 * @param live live fills from the venue
 * @param windowMs how far apart two fills may be and still compare
 */
export function paperVsLive(
  paper: readonly ComparableFill[],
  live: readonly ComparableFill[],
  windowMs: number = MATCH_WINDOW_MS,
) {
  if (live.length === 0)
    return {
      status: "no live fills yet: the comparison starts when live execution records fills",
      matched: 0,
      rows: [],
    };
  const used = new Set<ComparableFill>();
  const pairs: { kind: string; gap: Micro }[] = [];
  for (const l of [...live].sort((a, b) => a.at - b.at)) {
    const p = paper
      .filter(
        (x) =>
          !used.has(x) &&
          x.contractId === l.contractId &&
          x.side === l.side &&
          sizeBucket(x.quantity) === sizeBucket(l.quantity) &&
          Math.abs(x.at - l.at) <= windowMs,
      )
      .sort((a, b) => Math.abs(a.at - l.at) - Math.abs(b.at - l.at))
      .at(0);
    if (!p) continue;
    used.add(p);
    const perFee = (f: ComparableFill) => (f.fee * 1_000_000n) / f.quantity;
    const sign = l.side === "buy" ? 1n : -1n;
    pairs.push({ kind: p.kind, gap: sign * (l.price - p.price) + (perFee(l) - perFee(p)) });
  }
  const mean = (xs: typeof pairs) =>
    xs.length ? num(xs.reduce((a, x) => a + x.gap, ZERO) / BigInt(xs.length)) : null;
  const kinds = [...new Set(pairs.map((x) => x.kind))].sort();
  return {
    status: pairs.length ? "measured" : "live fills found, none comparable with a paper fill",
    matched: pairs.length,
    rows: [
      { group: "all", n: pairs.length, meanGapPerContract: mean(pairs) },
      ...kinds.map((k) => {
        const xs = pairs.filter((x) => x.kind === k);
        return { group: `order type: ${k}`, n: xs.length, meanGapPerContract: mean(xs) };
      }),
    ],
  };
}
