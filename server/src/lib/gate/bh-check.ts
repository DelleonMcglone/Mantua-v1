/**
 * Task 011 — an independent Benjamini–Hochberg recomputation for the
 * audit (deliberately not the Task 007 implementation): sort the raw
 * p-values, q_(i) = min over j ≥ i of p_(j)·m/j, capped at 1, returned in
 * the input order. Pure.
 */

export function benjaminiHochberg(p: readonly number[]): number[] {
  const m = p.length;
  const order = p.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const q = new Array<number>(m).fill(1);
  let running = 1;
  for (let k = m - 1; k >= 0; k -= 1) {
    running = Math.min(running, (order[k].v * m) / (k + 1));
    q[order[k].i] = Math.min(1, running);
  }
  return q;
}
