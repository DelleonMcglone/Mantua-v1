/**
 * Task 029 — integrity check 8, the preview requirement (pure): every
 * paper order must come from a stored preview on the same contract and
 * side, confirmed at or before the order, within the preview's validity,
 * at the order's size and limit. Orders started from chat are held to the
 * same rule: they are orders like any other.
 */

export interface OrderRow {
  id: number;
  contractId: string;
  side: string;
  quantity: number;
  limitPrice: number | null;
  placedMs: number;
  previewId: string | null;
}
export interface PreviewRow {
  id: string;
  contractId: string;
  side: string;
  expiresMs: number;
}
export interface DecisionRow {
  previewId: string;
  atMs: number;
  decision: string;
  size: number;
  limitPrice: number | null;
}

/** Equal to the millionth, the precision the tables store. */
const same = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) < 5e-7;

/**
 * @param orders the paper orders
 * @param previews the stored previews
 * @param decisions every decision recorded on a preview
 * @returns each order that fails, with every reason it fails
 */
export function previewViolations(
  orders: readonly OrderRow[],
  previews: readonly PreviewRow[],
  decisions: readonly DecisionRow[],
): { orderId: number; reason: string }[] {
  const out: { orderId: number; reason: string }[] = [];
  for (const o of orders) {
    const fail = (reason: string) => out.push({ orderId: o.id, reason });
    if (o.previewId === null) {
      fail("no preview id");
      continue;
    }
    const p = previews.find((x) => x.id === o.previewId);
    if (!p) {
      fail("preview not stored");
      continue;
    }
    if (p.contractId !== o.contractId || p.side !== o.side)
      fail("preview is on another contract or side");
    const c = decisions.find((d) => d.previewId === p.id && d.decision === "confirmed");
    if (!c) {
      fail("no confirmed decision on the preview");
      continue;
    }
    if (c.atMs > o.placedMs) fail("confirmed after the order was placed");
    if (c.atMs > p.expiresMs) fail("confirmed after the preview expired");
    if (!same(c.size, o.quantity) || !same(c.limitPrice, o.limitPrice))
      fail("size or limit differs from the confirmation");
  }
  return out;
}
