/**
 * Task 015 — the joint simulation. For each draw, every included source
 * draws from its own stream at the same time: a log-odds shift of P(home)
 * (summed across sources, so probabilities stay inside (0, 1)), a tie
 * rate, and a price shift. The quantity of interest (a payout probability,
 * an EV) is computed per draw. Widths are never added: the interval is
 * read from the joint draws. Seeded and reproducible.
 */

import { streamFor } from "./rng.ts";
import type { Draw, Source, SourceName } from "./types.ts";

export interface SimSpec {
  /** Central P(home). */
  pHome: number;
  /** Central tie rate. */
  tie: number;
  /** Central regulation-tie rate (default 0: not used). */
  regTie?: number;
  sources: readonly Source[];
  draws: number;
  seed: number;
  /** Sources switched off for this run (attribution, tests). */
  disabled?: ReadonlySet<SourceName>;
}

const logit = (p: number): number => Math.log(p / (1 - p));
const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/**
 * @param spec the central inputs, the sources, the draw count and the seed
 * @param f the quantity computed per draw
 * @returns one value of `f` per draw
 */
export function simulate(spec: SimSpec, f: (d: Draw) => number): number[] {
  const on = spec.sources.filter((s) => s.included && !spec.disabled?.has(s.name));
  const streams = new Map(on.map((s) => [s.name, streamFor(spec.seed, s.name)]));
  const base = logit(Math.min(Math.max(spec.pHome, 1e-9), 1 - 1e-9));
  const out: number[] = [];
  for (let i = 0; i < spec.draws; i++) {
    let z = base;
    let tie = spec.tie;
    let regTie = spec.regTie ?? 0;
    let priceShift = 0;
    for (const s of on) {
      const r = streams.get(s.name) ?? Math.random;
      if (s.logit) z += s.logit(i, r);
      if (s.tie) tie = s.tie(i, r);
      if (s.regTie) regTie = s.regTie(i, r);
      if (s.price) priceShift += s.price(i, r);
    }
    out.push(f({ pHome: sigmoid(z), tie, regTie, priceShift }));
  }
  return out;
}
