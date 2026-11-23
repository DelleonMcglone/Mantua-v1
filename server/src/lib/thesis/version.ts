/**
 * Task 021 — thesis versions. A thesis gets a new version, linked to the
 * one before, when Task 020's call or a key input changes before kickoff.
 * The key is the short list of inputs that matter; prices and
 * probabilities are held to the cent and the point so that ordinary ticks
 * do not make a version. The change list shows what moved.
 */

import type { ThesisInput } from "./types.ts";

export type Key = Record<string, string | number | boolean | null>;
export interface Change {
  field: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
}
const cents = (x: number | null | undefined): number | null =>
  x === null || x === undefined ? null : Math.round(x * 100);

/** @param i the thesis input @returns the key inputs of its version */
export function keyOf(i: ThesisInput): Key {
  const { assessment: a, facts: f, detail: d } = i;
  return {
    call: a.call,
    rulesVersion: a.rulesVersion,
    evLabel: f.ev.label,
    liquidity: f.liquidity.label,
    robustness: f.robustness.label,
    contracts: a.actionable?.contracts ?? null,
    priceCents: cents(f.price.average),
    payoutPoints: cents(d.payout?.probability),
    disagreement: d.explanation?.category ?? null,
    flips: f.robustness.flips.map((x) => x.scenario).join(", "),
    pendingFlips: f.pending
      .filter((p) => p.wouldFlip)
      .map((p) => p.what)
      .join(", "),
    waitTrigger: a.wait?.trigger ?? null,
    waitAt: a.wait?.at ?? null,
    toCheck: a.toCheck.join("; "),
    specVersion: f.spec.version,
    findings: (i.findings ?? []).map((x) => `${x.key}@${String(x.version)}`).join(", "),
  };
}

/**
 * @param before the previous version's key
 * @param after the new key
 * @returns each key input that changed, with its old and new value
 */
export function changes(before: Key, after: Key): Change[] {
  return Object.keys({ ...before, ...after })
    .filter((k) => (before[k] ?? null) !== (after[k] ?? null))
    .map((k) => ({ field: k, from: before[k] ?? null, to: after[k] ?? null }));
}
