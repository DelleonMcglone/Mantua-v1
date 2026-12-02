/**
 * Task 015 — random streams for the joint simulation. Each source gets its
 * own seeded stream (Task 006's Mulberry32), so switching one source off
 * never changes another source's draws. Normal draws by Box–Muller; Beta
 * draws from two Gamma draws (Marsaglia–Tsang). Deterministic for a seed.
 */

import { seededRandom } from "../calibration/random.ts";
import { SOURCE_NAMES, type Rand, type SourceName } from "./types.ts";

/**
 * @param seed the simulation seed
 * @param source the source the stream belongs to
 */
export const streamFor = (seed: number, source: SourceName): Rand =>
  seededRandom(seed + 7919 * (SOURCE_NAMES.indexOf(source) + 1));

/** @param rand a uniform stream @returns a standard normal draw */
export function normal(rand: Rand): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function gamma(shape: number, rand: Rand): number {
  if (shape < 1) return gamma(shape + 1, rand) * Math.pow(Math.max(rand(), 1e-12), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(rand);
    const v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(Math.max(rand(), 1e-12)) < 0.5 * x * x + d - d * v + d * Math.log(v))
      return d * v;
  }
}

/**
 * @param a Beta's first shape
 * @param b Beta's second shape
 * @param rand a uniform stream
 */
export function beta(a: number, b: number, rand: Rand): number {
  const x = gamma(a, rand);
  return x / (x + gamma(b, rand));
}
