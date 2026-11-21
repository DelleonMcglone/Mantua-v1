/**
 * Task 014 — the expected value of a filled position in a contract that
 * pays $1 on YES. Pure.
 *
 *   EV per contract = (1 − P(void)) × P(pay) + P(void) × refund − c
 *
 * where P(pay) is Task 013's payout probability given no void (a half
 * payout counts as 0.5), c the average fill price from the book walk, and
 * the refund on a void is the cost paid (the only refund rule priced; any
 * other needs its own rule). Break-even is the payout probability at which
 * EV is zero: with a refund at cost it is c itself.
 */

export interface PayoutInputs {
  /** Expected payout per contract given no void (Task 013 `expectedPayout`). */
  payoutProbability: number;
  pVoid: number;
  /** What a void refunds: the cost paid, or null when the contract cannot void. */
  voidRefund: "cost" | null;
}

export interface FillInputs {
  averagePrice: number;
  filledContracts: number;
}

export interface EvAtFill {
  perContract: number;
  total: number;
  /** EV ÷ cost: per dollar risked. */
  perDollar: number;
  breakEvenPayoutProbability: number;
}

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * @param p the payout probability, void probability and refund rule
 * @param f the average fill price and filled contracts
 * @throws when the contract can void but has no refund rule
 */
export function evAtFill(p: PayoutInputs, f: FillInputs): EvAtFill {
  if (p.pVoid > 0 && p.voidRefund === null)
    throw new Error("a contract that can void needs a refund rule");
  const c = f.averagePrice;
  const refund = p.pVoid > 0 ? c : 0;
  const perContract = (1 - p.pVoid) * p.payoutProbability + p.pVoid * refund - c;
  // EV = 0 ⇔ (1 − v)·P = c − v·c ⇔ P = c (refund at cost), or P = c with no void.
  return {
    perContract: r4(perContract),
    total: r4(perContract * f.filledContracts),
    perDollar: c > 0 ? r4(perContract / c) : 0,
    breakEvenPayoutProbability: r4(c),
  };
}
