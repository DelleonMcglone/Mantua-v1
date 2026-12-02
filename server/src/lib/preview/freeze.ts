/**
 * Task 028 — when a frozen preview stops being valid, and what a refresh
 * changed. A preview is valid until the first of:
 *
 *   - its expiry (the settings' seconds after it was created);
 *   - the worst fill price for its size moving by the settings' tolerance
 *     or more from the previewed one, either way;
 *   - any input going stale (Task 012), the market no longer open, the
 *     contract's rules changing (a new Task 013 spec version), Mantua's
 *     call changing (Task 020), or an event affecting the game (Task 031).
 *
 * Then it must be refreshed; the refreshed preview lists what changed.
 * Pure.
 */

import type { Preview } from "./types.ts";

export interface Frozen {
  expiresAt: number;
  worstPrice: number | null;
  specVersion: number | null;
  call: string;
}
export interface Current {
  at: number;
  worstPrice: number | null;
  stale: boolean;
  staleReasons: string[];
  specVersion: number | null;
  call: string | null;
  status: string | null;
  /** Task 031: events that affected the game since the preview was made. */
  events?: string[];
}

/**
 * @param p what the preview froze
 * @param c the sources now
 * @param tolerance the settings' price tolerance, per contract
 * @returns whether it is still valid, and every reason it is not
 */
export function validity(
  p: Frozen,
  c: Current,
  tolerance: number,
): { valid: boolean; reasons: string[] } {
  const r: string[] = [];
  if (c.at > p.expiresAt) r.push(`expired at ${new Date(p.expiresAt).toISOString()}`);
  if (p.worstPrice === null || c.worstPrice === null)
    r.push("no worst price to compare for this size");
  else if (Math.abs(c.worstPrice - p.worstPrice) >= tolerance - 1e-9)
    r.push(
      `the worst price moved from ${String(p.worstPrice)} to ${String(c.worstPrice)} (tolerance ${String(tolerance)})`,
    );
  if (c.stale) r.push(`stale data: ${c.staleReasons.join(", ")}`);
  if (c.status !== "open") r.push(`the market is ${c.status ?? "unknown"}, not open`);
  if (c.specVersion !== p.specVersion)
    r.push(
      `the contract's rules changed (spec version ${String(p.specVersion)} → ${String(c.specVersion)})`,
    );
  if (c.call !== p.call) r.push(`Mantua's call changed from ${p.call} to ${c.call ?? "none"}`);
  for (const e of c.events ?? []) r.push(`an event affected this game: ${e}`);
  return { valid: r.length === 0, reasons: r };
}

/**
 * @param before the preview refreshed
 * @param after its refresh
 * @returns each number, input or call that changed, before and after
 */
export function changes(
  before: Omit<Preview, "changes">,
  after: Omit<Preview, "changes">,
): Preview["changes"] {
  const out: Preview["changes"] = [];
  if (before.call !== after.call)
    out.push({ key: "call", label: "Mantua's call", before: before.call, after: after.call });
  for (const k of ["size", "limitPrice", "kind"] as const)
    if (before.input[k] !== after.input[k])
      out.push({
        key: `input.${k}`,
        label: `Your ${k === "limitPrice" ? "limit price" : k}`,
        before: before.input[k],
        after: after.input[k],
      });
  const old = new Map(before.sections.flatMap((s) => s.numbers).map((n) => [n.key, n]));
  for (const n of after.sections.flatMap((s) => s.numbers)) {
    const o = old.get(n.key);
    if (o && o.value !== n.value)
      out.push({ key: n.key, label: n.label, before: o.value, after: n.value });
  }
  return out;
}
