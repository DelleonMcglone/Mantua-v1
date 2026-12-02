/**
 * Task 031 — checking a Task 021 thesis after an event: each item of its
 * monitoring checklist against Task 020's facts re-read now, and its
 * invalidation condition (Task 021: the call became Pass before kickoff).
 * Items the facts cannot settle (a scenario coming true, the fill-price
 * stop) are reported as "not checked automatically", never guessed. Pure.
 */

import type { Watch } from "../thesis/types.ts";
import type { Assessment, Facts } from "../trade-quality/types.ts";

export type ItemState = "met" | "not met" | "arrived" | "pending" | "not checked automatically";
export interface ThesisCheck {
  items: { watch: string; state: ItemState; now: string }[];
  invalidated: boolean;
  why: string | null;
}

function itemOf(w: Watch, f: Facts, now: number): { state: ItemState; now: string } {
  if (w.field === "facts.data.stale")
    return {
      state: f.data.stale ? "met" : "not met",
      now: f.data.stale ? f.data.staleReasons.join(", ") : "fresh",
    };
  if (w.field === "facts.spec.unreviewedChange")
    return {
      state: f.spec.unreviewedChange ? "met" : "not met",
      now: f.spec.unreviewedChange ? "unreviewed change" : "no change",
    };
  if (w.field === "facts.liquidity.label") {
    const below = f.liquidity.label === "thin" || f.liquidity.label === "not tradeable";
    return { state: below ? "met" : "not met", now: f.liquidity.label };
  }
  if (w.field === "facts.ev.label")
    return { state: f.ev.label === "positive" ? "not met" : "met", now: f.ev.label };
  const pending = /^facts\.pending\.(\d+)\.at$/.exec(w.field);
  if (pending) {
    const p = f.pending.at(Number(pending[1]));
    return p
      ? { state: p.at <= now ? "arrived" : "pending", now: new Date(p.at).toISOString() }
      : { state: "not checked automatically", now: "no longer pending" };
  }
  return { state: "not checked automatically", now: "—" };
}

/**
 * @param monitoring the thesis's checklist
 * @param a Task 020's assessment now
 * @param f the facts it was made from
 * @param now unix ms
 */
export function checkThesis(
  monitoring: readonly Watch[],
  a: Assessment,
  f: Facts,
  now: number,
): ThesisCheck {
  const items = monitoring.map((w) => ({
    watch: `${w.watch}: ${w.threshold}`,
    ...itemOf(w, f, now),
  }));
  const invalidated = a.call === "Pass" && now < a.kickoffMs;
  return {
    items,
    invalidated,
    why: invalidated ? `the call is now Pass: ${a.reasons.join("; ")}` : null,
  };
}
