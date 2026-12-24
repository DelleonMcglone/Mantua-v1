/**
 * Task 014 — when EV cannot be computed, and why. Checked in order: the
 * contract's spec (Task 013: in force at as_of and complete), its market
 * status, the order book (present and fresh, Task 012), a probability
 * (an approved signal or the consensus), and something to buy. Pure.
 */

import type { EvInputs } from "./evaluate.ts";

/**
 * @param i the evaluation inputs
 * @returns the reason EV cannot be computed, or null
 */
export function notEvaluable(
  i: Pick<EvInputs, "spec" | "status" | "book" | "probability">,
): string | null {
  if (i.spec === null) return "no contract spec in force at as_of";
  if (!i.spec.complete) return `spec incomplete: ${i.spec.missing.join(", ")}`;
  if (i.status !== null && i.status !== "open") return `market ${i.status}`;
  if (i.book === null) return "no order book at as_of";
  if (i.book.stale) return `stale order book: ${i.book.staleReasons.join(", ")}`;
  if (i.probability === null) return "no consensus or approved signal at as_of";
  if (i.book.asks.length === 0) return "no asks: nothing to buy at as_of";
  return null;
}
