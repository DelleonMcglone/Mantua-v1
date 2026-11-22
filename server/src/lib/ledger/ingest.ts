/**
 * Task 022 — venue history as ledger events. Each venue row becomes one
 * event carrying the venue's record id, so appending the same history
 * again adds nothing.
 *
 *  - A fill with no fee row gets an estimated fee from Task 016's
 *    schedule, marked estimated. When the venue's fee arrives, the
 *    estimate is reversed and the actual fee appended.
 *  - A position the venue reports that the ledger does not hold was
 *    opened outside Mantua: it is added as a buy with source "venue" at
 *    the venue's average price, with a note saying so.
 * Pure.
 */

import { replaceEstimate } from "./events.ts";
import type { Account, LedgerEvent, LedgerPosition, NewEvent } from "./types.ts";
import type { VenueRecord, VenueReport } from "./venue-report.ts";

const ESTIMATE = ":fee-estimate";
const SIGN: Readonly<Record<VenueRecord["kind"], 1 | -1>> = {
  deposit: 1,
  withdrawal: -1,
  buy: -1,
  sell: 1,
  fee: -1,
  settlement: 1,
  refund: 1,
  transfer: 1,
};
const TYPE: Readonly<Record<VenueRecord["kind"], NewEvent["type"]>> = {
  deposit: "deposit",
  withdrawal: "withdrawal",
  buy: "fill",
  sell: "fill",
  fee: "fee",
  settlement: "settlement",
  refund: "refund",
  transfer: "transfer",
};

function eventOf(a: Account, r: VenueRecord): NewEvent {
  const fill = r.kind === "buy" || r.kind === "sell";
  return {
    accountId: a.id,
    venue: a.venue,
    type: TYPE[r.kind],
    contractId: r.contractId,
    side: fill ? (r.kind as "buy" | "sell") : r.side,
    quantity: r.quantity,
    price: fill ? r.price : null,
    amount: r.amount * SIGN[r.kind] + 0,
    currency: a.currency,
    venueTime: r.time,
    source: "venue",
    venueRecordId: r.recordId,
    reverses: null,
    estimated: false,
    note: null,
    links: null,
  };
}

/**
 * @param a the account
 * @param records the venue's history rows
 * @param ledger the account's events so far, with venue record ids opened
 * @param estimateFee Task 016's fee for a fill (contracts, price, time), or null when no rule applies
 * @returns the events to append; already-recorded rows are left for the store to skip
 */
export function eventsFrom(
  a: Account,
  records: readonly VenueRecord[],
  ledger: readonly LedgerEvent[],
  estimateFee: (quantity: number, price: number, at: number) => number | null = () => null,
): NewEvent[] {
  const out: NewEvent[] = [];
  const feeFor = new Set(records.filter((r) => r.kind === "fee").map((r) => r.forRecordId));
  const known = new Set(ledger.map((e) => e.venueRecordId));
  for (const r of records) {
    if (r.kind === "fee" && r.forRecordId !== null) {
      const estimate = ledger.find(
        (e) => e.venueRecordId === `${r.forRecordId ?? ""}${ESTIMATE}` && e.estimated,
      );
      const reversed = estimate && ledger.some((e) => e.reverses === estimate.id);
      if (estimate && !reversed && !known.has(r.recordId)) {
        out.push(...replaceEstimate(estimate, eventOf(a, r)));
        continue;
      }
    }
    out.push(eventOf(a, r));
    const fill = r.kind === "buy" || r.kind === "sell";
    if (!fill || feeFor.has(r.recordId) || r.quantity === null || r.price === null) continue;
    const fee = estimateFee(r.quantity, r.price, r.time);
    if (fee !== null && fee > 0)
      out.push({
        ...eventOf(a, { ...r, kind: "fee", amount: fee, side: r.kind as "buy" | "sell" }),
        venueRecordId: `${r.recordId}${ESTIMATE}`,
        estimated: true,
        note: "estimated from the fee schedule in force (Task 016) until the venue's fee arrives",
      });
  }
  return out;
}

/**
 * Positions the venue reports that the ledger does not hold at all.
 * @returns a buy event for each, at the venue's average price; one with no price is left for the owner
 */
export function outsidePositions(
  a: Account,
  report: VenueReport,
  derived: readonly LedgerPosition[],
): NewEvent[] {
  const held = new Set(derived.filter((p) => p.quantity > 0).map((p) => p.contractId));
  return report.positions
    .filter((p) => p.quantity > 0 && !held.has(p.contractId) && p.averagePrice !== null)
    .map((p) => ({
      ...eventOf(a, {
        recordId: `outside:${p.contractId}:${String(report.fetchedAt)}`,
        kind: "buy",
        contractId: p.contractId,
        quantity: p.quantity,
        price: p.averagePrice,
        amount: p.quantity * (p.averagePrice ?? 0),
        forRecordId: null,
        side: null,
        time: report.fetchedAt,
      }),
      note: "opened outside Mantua: added from the venue's position report at its average price",
    }));
}
