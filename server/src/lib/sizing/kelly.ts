/**
 * Task 018 — the Kelly stake for a contract that pays $1.
 *
 * Buying at net effective price c (average fill plus fees and other costs
 * per contract) with payout probability p, the full Kelly stake as a share
 * of capital is
 *
 *     f* = (p − c) / (1 − c)
 *
 * (NO is the same formula on the other outcome token, with its own p and
 * c). With a void probability v, a void refunds the price paid but not the
 * fees k, so each dollar staked returns (1 − c)/c with probability
 * (1 − v)·p, −1 with (1 − v)·(1 − p), and −k/c with v; the stake that
 * maximizes expected log growth is found by bisection. p is Task 013's
 * payout probability given no void (a half-paying tie enters through its
 * expected value). Never negative, and never above the settings' ceiling.
 * Pure.
 */

export interface KellyInput {
  /** Payout probability given no void. */
  p: number;
  /** Net effective price per contract: average fill + fees + other costs. */
  c: number;
  pVoid: number;
  /** The part of c that a void does not refund (fees and other costs per contract). */
  notRefunded: number;
}

/**
 * @param i the probability, price and void terms
 * @param ceiling the largest stake allowed, as a share of capital
 * @returns the full Kelly stake as a share of capital, in [0, ceiling]
 */
export function kellyStake(i: KellyInput, ceiling = 1): number {
  const { p, c } = i;
  if (!(c > 0 && c < 1) || !(p > 0)) return 0;
  if (i.pVoid <= 0) return Math.min(Math.max((p - c) / (1 - c), 0), ceiling);
  const outcomes = [
    { q: (1 - i.pVoid) * p, r: (1 - c) / c },
    { q: (1 - i.pVoid) * (1 - p), r: -1 },
    { q: i.pVoid, r: -i.notRefunded / c },
  ];
  // d/df of E[log(1 + f r)]: positive at 0 only when the bet has an edge
  const slope = (f: number) => outcomes.reduce((a, o) => a + (o.q * o.r) / (1 + f * o.r), 0);
  if (slope(0) <= 0) return 0;
  let lo = 0;
  let hi = Math.min(ceiling, 1 - 1e-9);
  if (slope(hi) >= 0) return hi;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (slope(mid) > 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * The probability of losing money on the position: any outcome other than
 * a payout (a void still loses the fees).
 */
export const probabilityOfLoss = (i: Pick<KellyInput, "p" | "pVoid" | "notRefunded">): number =>
  (1 - i.pVoid) * (1 - i.p) + (i.notRefunded > 0 ? i.pVoid : 0);
