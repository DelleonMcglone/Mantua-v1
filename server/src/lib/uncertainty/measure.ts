/**
 * Task 015 — `measure`: run the joint simulation and build the uncertainty
 * object that travels with a probability or an EV.
 *
 *  - central: the quantity with every source at its central value;
 *  - 50, 80 and 95% intervals from the joint draws (never added widths);
 *  - every source with its note, included or not;
 *  - attribution: each included source switched off in turn (its own
 *    stream, so the others' draws are unchanged); its share is the 80%
 *    width it removes over the sum removed by all. Approximate: joint
 *    widths are not additive, and the shares say so by summing to 1 only
 *    after normalizing;
 *  - the main driver: the source with the largest share, in plain words;
 *  - what would narrow it: the 80% width with each source resolved.
 * Deterministic for a seed.
 */

import { simulate, type SimSpec } from "./simulate.ts";
import { intervals, width } from "./summarize.ts";
import type { Draw, SourceName, Uncertainty } from "./types.ts";

const IF_RESOLVED: Record<SourceName, string> = {
  estimation: "if the estimate's own spread resolved (books agreeing, a tighter weight fit)",
  model: "if the approved signals agreed",
  input: "when the uncertain inputs are confirmed (player status, a current probability)",
  price: "if filled at the price at as_of (a limit order at that price)",
  contract: "if the tie rates were known exactly",
};
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const round = (iv: [number, number]): [number, number] => [r4(iv[0]), r4(iv[1])];

/**
 * @param spec the central inputs, sources, draw count and seed
 * @param f the quantity computed per draw
 * @returns the uncertainty object (draws are not kept: the seed reproduces them)
 */
export function measure(spec: SimSpec, f: (d: Draw) => number): Uncertainty {
  const all = simulate(spec, f);
  const central = f({ pHome: spec.pHome, tie: spec.tie, regTie: spec.regTie ?? 0, priceShift: 0 });
  const iv = intervals(all);
  const w80 = width(iv["80"]);
  const on = spec.sources.filter((s) => s.included && !spec.disabled?.has(s.name));
  const without = on.map((s) => {
    const disabled = new Set([...(spec.disabled ?? []), s.name]);
    return {
      name: s.name,
      note: s.note,
      w: width(intervals(simulate({ ...spec, disabled }, f))["80"]),
    };
  });
  const removed = without.map((x) => ({ ...x, removed: Math.max(w80 - x.w, 0) }));
  const total = removed.reduce((a, x) => a + x.removed, 0);
  const attribution = removed.map((x) => ({
    name: x.name,
    share: total > 0 ? r4(x.removed / total) : 0,
  }));
  const top = [...removed].sort((a, b) => b.removed - a.removed).at(0);
  return {
    central: r4(central),
    intervals: { "50": round(iv["50"]), "80": round(iv["80"]), "95": round(iv["95"]) },
    sources: spec.sources.map((s) => ({
      name: s.name,
      included: s.included && !spec.disabled?.has(s.name),
      note: s.note,
    })),
    drawCount: spec.draws,
    seed: spec.seed,
    attribution,
    driver:
      top && w80 > 0 && total > 0
        ? `${top.name}: ${top.note} (${String(Math.round((top.removed / total) * 100))}% of the 80% width)`
        : null,
    narrowing: [...without]
      .sort((a, b) => a.w - b.w)
      .map((x) => ({ source: x.name, ifResolved: IF_RESOLVED[x.name], width80: r4(x.w) })),
  };
}
