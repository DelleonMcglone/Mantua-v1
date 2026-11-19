/**
 * Task 006 — the one seeded random generator for every bootstrap in the
 * codebase: Mulberry32, exact 32-bit integer arithmetic (`Math.imul`,
 * unsigned shifts), uniform on [0, 1), identical on every machine. (Task
 * 004 replaced a floating-point LCG that overflowed 2^53 and cycled.)
 *
 * @param seed any integer
 * @returns the next value in [0, 1) on each call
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
