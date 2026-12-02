/**
 * Task 021 — reviews over time: the count of each label, closing line
 * value, and results by disagreement type and by factor. The factor rows
 * are data for Task 009's track record. They change no model and no rule;
 * a person reads them. Pure.
 */

import { LABELS, type Review, type ReviewLabel } from "./review.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const mean = (xs: number[]): number | null =>
  xs.length ? r4(xs.reduce((a, x) => a + x, 0) / xs.length) : null;
const clvs = (rs: readonly Review[]): number[] =>
  rs.map((r) => r.closingLineValue).filter((x): x is number => x !== null);

/** @param reviews every review written so far */
export function aggregate(reviews: readonly Review[]) {
  const labels = Object.fromEntries(
    LABELS.map((l) => [l, reviews.filter((r) => r.label === l).length]),
  ) as Record<ReviewLabel, number>;
  const group = (rs: readonly Review[]) => ({
    n: rs.length,
    won: rs.filter((r) => r.outcome === "won").length,
    lost: rs.filter((r) => r.outcome === "lost").length,
    meanClv: mean(clvs(rs)),
    clvN: clvs(rs).length,
  });
  const types = [...new Set(reviews.map((r) => r.disagreement ?? "none recorded"))].sort();
  const factors = [...new Set(reviews.flatMap((r) => r.factors.map((f) => f.factor)))].sort();
  return {
    reviews: reviews.length,
    note: reviews.length === 0 ? "no thesis has been reviewed yet" : null,
    labels,
    closingLineValue: { n: clvs(reviews).length, mean: mean(clvs(reviews)) },
    pnlUsd: r4(reviews.reduce((a, r) => a + (r.pnlUsd ?? 0), 0)),
    byDisagreement: types.map((t) => ({
      disagreement: t,
      ...group(reviews.filter((r) => (r.disagreement ?? "none recorded") === t)),
    })),
    /** For Task 009's track record, as data: how each factor's assumption resolved, and the results when it held or failed. */
    byFactor: factors.map((name) => {
      const of = (check: string) =>
        reviews.filter((r) => r.factors.some((f) => f.factor === name && f.check === check));
      return {
        factor: name,
        held: of("held").length,
        failed: of("failed").length,
        unverifiable: of("unverifiable").length,
        wonWhenHeld: of("held").filter((r) => r.outcome === "won").length,
        wonWhenFailed: of("failed").filter((r) => r.outcome === "won").length,
      };
    }),
  };
}
