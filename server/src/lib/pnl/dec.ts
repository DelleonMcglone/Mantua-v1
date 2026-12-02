/**
 * Task 023 — exact decimal money. Every amount is a whole number of
 * millionths (a `bigint` of micro-units), so sums and differences are
 * exact and no binary floating point touches money.
 *
 * Rounding, where a result cannot be exact:
 *  - a product or quotient is rounded to the millionth, half away from zero;
 *  - a split of a total across parts (`allocate`) gives each part its
 *    floor share and hands the leftover millionths to the largest
 *    remainders, so the parts always add up to the total exactly.
 *
 * The ledger stores amounts to six decimals, so reading one in is exact.
 * This is the only file that converts between numbers and money.
 */

/** Money, quantities and prices in millionths. */
export type Micro = bigint;
export const SCALE = 1_000_000n;
export const ZERO: Micro = 0n;

/** A ledger value (six decimals at most) as exact micro-units. */
export function micro(x: number | string | null | undefined): Micro {
  if (x === null || x === undefined) return ZERO;
  const s = typeof x === "number" ? x.toFixed(6) : x;
  // the fraction group always matches (empty when there is none); digits past the sixth are dropped
  const m = /^(-?)(\d+)\.?(\d{0,6})\d*$/.exec(s.trim());
  if (!m) throw new Error(`not a decimal amount: ${s}`);
  const v = BigInt(m[2]) * SCALE + BigInt(m[3].padEnd(6, "0"));
  return m[1] === "-" ? -v : v;
}

/** Micro-units as a number for output: the nearest double to the exact decimal. */
export const num = (m: Micro): number => Number(m) / 1e6;

/** Micro-units as a decimal string with six places: exact. */
export function text(m: Micro): string {
  const a = m < 0n ? -m : m;
  return `${m < 0n ? "-" : ""}${String(a / SCALE)}.${String(a % SCALE).padStart(6, "0")}`;
}

/** n ÷ d rounded half away from zero. */
function div(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new Error("division by zero");
  const neg = n < 0n !== d < 0n;
  const [a, b] = [n < 0n ? -n : n, d < 0n ? -d : d];
  const q = (2n * a + b) / (2n * b);
  return neg ? -q : q;
}

/** a × b (both in millionths), rounded to the millionth. */
export const mul = (a: Micro, b: Micro): Micro => div(a * b, SCALE);
/** a ÷ b (both in millionths), rounded to the millionth. */
export const quo = (a: Micro, b: Micro): Micro => div(a * SCALE, b);
/** total × part ÷ whole, rounded to the millionth. */
export const share = (total: Micro, part: Micro, whole: Micro): Micro => div(total * part, whole);
export const sum = (xs: readonly Micro[]): Micro => xs.reduce((a, x) => a + x, ZERO);

/**
 * Split a total across weights so the parts add up to it exactly.
 * @param total the amount to split
 * @param weights each part's non-negative weight
 * @returns one part per weight; all zero weights give all to the last part
 */
export function allocate(total: Micro, weights: readonly Micro[]): Micro[] {
  const whole = sum(weights);
  if (weights.length === 0) return [];
  if (whole === 0n) return weights.map((_, k) => (k === weights.length - 1 ? total : ZERO));
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const floors = weights.map((w) => (abs * w) / whole);
  let left = abs - sum(floors);
  const order = weights
    .map((w, k) => ({ k, r: (abs * w) % whole }))
    .sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.k - b.k));
  for (const { k } of order) {
    if (left === 0n) break;
    floors[k] = (floors[k] ?? ZERO) + 1n;
    left -= 1n;
  }
  return floors.map((f) => f * sign);
}
