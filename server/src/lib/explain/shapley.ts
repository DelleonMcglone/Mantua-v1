/**
 * Task 009 — exact Shapley values for a small number of inputs (2^n
 * coalitions). Used for the Task 003 estimator, which adds its terms in
 * probability points and then clamps and takes log-odds: the Shapley
 * values split v(all) − v(none) among the terms exactly, interactions
 * included. Pure.
 */

/**
 * @param n number of players (≤ 12)
 * @param v value of a coalition, given as a bit mask
 * @returns each player's Shapley value
 */
export function shapley(n: number, v: (mask: number) => number): number[] {
  if (n > 12) throw new Error("shapley: too many players for the exact method");
  const fact = [1];
  for (let i = 1; i <= n; i += 1) fact.push(fact[i - 1] * i);
  const values = Array.from({ length: 1 << n }, (_, m) => v(m));
  const phi = Array.from({ length: n }, () => 0);
  for (let m = 0; m < 1 << n; m += 1) {
    let size = 0;
    for (let k = 0; k < n; k += 1) if (m & (1 << k)) size += 1;
    for (let i = 0; i < n; i += 1) {
      if (m & (1 << i)) continue;
      const w = (fact[size] * fact[n - size - 1]) / fact[n];
      phi[i] += w * (values[m | (1 << i)] - values[m]);
    }
  }
  return phi;
}
