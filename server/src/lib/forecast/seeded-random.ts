/**
 * A seeded random generator for bootstrap resampling, uniform on [0, 1),
 * in exact 32-bit integer arithmetic (Mulberry32: `Math.imul`, unsigned
 * shifts), so the same seed gives the same sequence on every machine.
 *
 * It replaces the floating-point LCG `(s · 1103515245 + 12345) mod 2^31`
 * the confidence measure, the shadow Elo report and the team-strength
 * replay each carried: the product exceeds 2^53, loses its low bits, leaves
 * the integer sequence after one step and falls into short cycles (11,460
 * distinct values in 200,000 draws), so their bootstrap intervals were too
 * narrow and lopsided (found in Task 004, D-156).
 *
 * @param seed any integer; the four callers keep their historical seeds
 * @returns a function returning the next value in [0, 1)
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
