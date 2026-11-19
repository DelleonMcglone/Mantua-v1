/**
 * Task 007 — false discovery rate control (Benjamini–Hochberg 1995). For
 * m p-values sorted ascending, the adjusted value of the i-th is
 * min over j ≥ i of p_(j) · m / j, capped at 1; a test is significant at
 * level q when its adjusted value is at most q. Valid for independent or
 * positively dependent tests. Returned in the input order. Pure.
 */

/** @returns BH-adjusted p-values (q-values), in the order given */
export function benjaminiHochberg(ps: readonly number[]): number[] {
  const m = ps.length;
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m).fill(1);
  let running = 1;
  for (let k = m - 1; k >= 0; k -= 1) {
    const [p, i] = order[k];
    running = Math.min(running, (p * m) / (k + 1));
    out[i] = Math.min(1, Math.round(running * 1e12) / 1e12);
  }
  return out;
}
