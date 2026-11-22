/**
 * Task 024 — the numerical pieces of the correlated slate simulation: a
 * seeded standard normal draw (Box–Muller), the inverse of the normal
 * distribution function (Acklam's rational approximation, accurate to
 * about 1e-9), and the Cholesky factor of a correlation matrix. A matrix
 * that is not positive definite is pulled toward the identity in steps of
 * 10% until it is, and the result says how far. Pure.
 */

/** @param rand a uniform source on [0, 1) @returns a function drawing standard normals */
export function normalFrom(rand: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const z = spare;
      spare = null;
      return z;
    }
    const u = Math.max(rand(), 1e-300);
    const v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

const A = [
  -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
  2.506628277459239,
];
const B = [
  -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572,
];
const C = [
  -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
  4.374664141464968, 2.938163982698783,
];
const D = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
const poly = (c: readonly number[], x: number): number => c.reduce((a, k) => a * x + k, 0);

/** @param p a probability in (0, 1) @returns z with Φ(z) = p */
export function inverseNormal(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return poly(C, q) / (poly(D, q) * q + 1);
  }
  if (p > 1 - 0.02425) return -inverseNormal(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return (poly(A, r) * q) / (poly(B, r) * r + 1);
}

function factor(m: readonly (readonly number[])[]): number[][] | null {
  const n = m.length;
  const l = m.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i += 1)
    for (let j = 0; j <= i; j += 1) {
      let s = m[i][j];
      for (let k = 0; k < j; k += 1) s -= l[i][k] * l[j][k];
      if (i === j) {
        if (s <= 1e-10) return null;
        l[i][j] = Math.sqrt(s);
      } else l[i][j] = s / l[j][j];
    }
  return l;
}

/**
 * @param matrix a symmetric matrix with ones on the diagonal
 * @returns its lower Cholesky factor, and how much the off-diagonals were scaled to make it positive definite (1: not at all)
 */
export function cholesky(matrix: readonly (readonly number[])[]): {
  l: number[][];
  scaled: number;
} {
  let scaled = 1;
  for (let step = 0; step <= 10; step += 1) {
    const m = matrix.map((row, i) => row.map((x, j) => (i === j ? 1 : x * scaled)));
    const l = factor(m);
    if (l) return { l, scaled };
    scaled = Math.round((scaled - 0.1) * 10) / 10;
  }
  return { l: matrix.map((_, i) => matrix.map((__, j) => (i === j ? 1 : 0))), scaled: 0 };
}
