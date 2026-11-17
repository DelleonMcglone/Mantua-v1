/**
 * Task 004 — L2-penalised logistic regression with an optional fixed
 * offset, by Newton's method. Every adjustment's weight is fitted with it
 * on training seasons only: y ~ σ(offset + β·x), penalty λ·Σβ² over the
 * columns not listed in `unpenalized` (the intercept / home column). The
 * penalty is the shrinkage the brief asks for on small-sample effects.
 * Pure.
 */

export interface RidgeRow {
  x: number[];
  y: 0 | 1;
  offset?: number;
}

export interface RidgeFit {
  beta: number[];
  iterations: number;
}

/** Solve A·x = b by Gaussian elimination with partial pivoting; null when singular. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let piv = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (Math.abs(m[piv][c]) < 1e-12) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k += 1) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

export const predictLogit = (beta: readonly number[], x: readonly number[], offset = 0): number =>
  beta.reduce((s, b, i) => s + b * (x[i] ?? 0), offset);

/**
 * @param opts.lambda L2 penalty
 * @param opts.unpenalized column indices left free (the intercept)
 */
export function ridgeLogistic(
  rows: readonly RidgeRow[],
  opts: { lambda: number; unpenalized: readonly number[] },
): RidgeFit | null {
  if (rows.length === 0 || rows.every((r) => r.y === 1) || rows.every((r) => r.y === 0))
    return null;
  const p = rows[0].x.length;
  let beta = Array.from({ length: p }, () => 0);
  for (let it = 1; it <= 100; it += 1) {
    const g = beta.map((b, j) => (opts.unpenalized.includes(j) ? 0 : -2 * opts.lambda * b));
    const h = beta.map((_, i) =>
      beta.map((__, j) => (i === j && !opts.unpenalized.includes(i) ? 2 * opts.lambda : 0)),
    );
    for (const r of rows) {
      const mu = 1 / (1 + Math.exp(-predictLogit(beta, r.x, r.offset ?? 0)));
      const w = mu * (1 - mu);
      for (let i = 0; i < p; i += 1) {
        g[i] += (r.y - mu) * r.x[i];
        for (let j = 0; j < p; j += 1) h[i][j] += w * r.x[i] * r.x[j];
      }
    }
    const step = solve(h, g);
    if (!step) return null;
    beta = beta.map((b, i) => b + step[i]);
    if (beta.some((b) => !Number.isFinite(b))) return null;
    if (step.every((s) => Math.abs(s) < 1e-9)) return { beta, iterations: it };
  }
  return { beta, iterations: 100 };
}
