/**
 * Task 021 — the review of a settled thesis, from structured data only.
 *
 * Label rules, in order:
 *  - "no result (tie or void)": the side was paid neither 1 nor 0.
 *  - "unverifiable": no "Why Mantua differs" factor could be checked
 *    after the game.
 *  - a factor failed (a key assumption did not hold):
 *      the side won → "right for the wrong reasons";
 *      the side lost → "wrong reasoning".
 *  - no factor failed and at least one held:
 *      won → "right for the right reasons";
 *      lost → "wrong but reasonable".
 *
 * Closing line value = the closing price − the price when the thesis was
 * written, for the thesis's side: positive means the market moved toward
 * Mantua's view. Nothing here changes a model or a rule. Pure.
 */

export type FactorCheck = "held" | "failed" | "unverifiable";
export const LABELS = [
  "right for the right reasons",
  "right for the wrong reasons",
  "wrong but reasonable",
  "wrong reasoning",
  "unverifiable",
  "no result (tie or void)",
] as const;
export type ReviewLabel = (typeof LABELS)[number];

export interface ReviewInput {
  contractId: string;
  side: "yes" | "no";
  disagreement: string | null;
  /** What one contract of the thesis's side was paid: 1, 0, or a part for a tie or a void. */
  paid: number;
  /** The price when the last version was written, and the last stored price before kickoff. */
  entryPrice: number | null;
  closingPrice: number | null;
  /** The position, when the thesis was paper-traded or traded: contracts and the price paid with costs. */
  traded: { contracts: number; price: number } | null;
  /** Each "Why Mantua differs" factor and whether it resolved as assumed. */
  factors: { factor: string; check: FactorCheck; note: string }[];
  /** Whether the thesis was invalidated before kickoff, and why. */
  invalidated: string[] | null;
  /** Listed risks that occurred. */
  risksOccurred: string[];
}
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** @param i what is known after settlement @returns the review and its label */
export function reviewThesis(i: ReviewInput) {
  const outcome = i.paid === 1 ? "won" : i.paid === 0 ? "lost" : "tie or void";
  const failed = i.factors.filter((f) => f.check === "failed");
  const held = i.factors.filter((f) => f.check === "held");
  const label: ReviewLabel =
    outcome === "tie or void"
      ? "no result (tie or void)"
      : failed.length === 0 && held.length === 0
        ? "unverifiable"
        : failed.length > 0
          ? outcome === "won"
            ? "right for the wrong reasons"
            : "wrong reasoning"
          : outcome === "won"
            ? "right for the right reasons"
            : "wrong but reasonable";
  const clv =
    i.entryPrice === null || i.closingPrice === null ? null : r4(i.closingPrice - i.entryPrice);
  return {
    contractId: i.contractId,
    side: i.side,
    disagreement: i.disagreement,
    outcome,
    paid: i.paid,
    pnlUsd: i.traded ? r4(i.traded.contracts * (i.paid - i.traded.price)) : null,
    closingLineValue: clv,
    marketMovedToward: clv === null ? null : clv > 0,
    factors: i.factors,
    invalidated: i.invalidated,
    risksOccurred: i.risksOccurred,
    label,
    why:
      label === "unverifiable"
        ? "no factor could be checked after the game"
        : label === "no result (tie or void)"
          ? "the contract paid neither side in full"
          : failed.length > 0
            ? `a key assumption failed: ${failed.map((f) => f.factor).join(", ")}`
            : `the checked factors held: ${held.map((f) => f.factor).join(", ")}`,
  };
}
export type Review = ReturnType<typeof reviewThesis>;
