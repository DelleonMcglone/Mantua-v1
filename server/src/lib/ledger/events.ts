/**
 * Task 022 — what makes a ledger event valid, and how one is corrected.
 *
 * Sign rules (cash effect in the account's currency, positive is cash in):
 *   deposit > 0 · withdrawal < 0 · fill buy = −quantity × price ·
 *   fill sell = +quantity × price · fee ≤ 0 · settlement ≥ 0 ·
 *   refund ≥ 0 · transfer and adjustment: either sign, not zero.
 *
 * An event is never edited or deleted. A correction is a new event that
 * reverses the original: the same type, contract and quantity, the
 * opposite amount, and a reference to it. Pure.
 */

import type { LedgerEvent, NewEvent } from "./types.ts";

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6;

/**
 * @param e the event about to be appended
 * @param original the event it reverses, when it is a reversal
 * @returns every reason the event is not valid; empty when it is
 */
export function invalid(e: NewEvent, original: LedgerEvent | null = null): string[] {
  const out: string[] = [];
  const need = (ok: boolean, why: string) => {
    if (!ok) out.push(why);
  };
  need(Number.isFinite(e.amount), "the amount is not a number");
  need(e.currency.length > 0, "the currency is missing");
  if (e.reverses !== null) {
    need(
      original !== null && original.id === e.reverses,
      "the reversed event is not in the ledger",
    );
    need(Boolean(e.note), "a reversal needs a note");
    if (original) {
      need(
        original.reverses === null,
        "a reversal cannot itself be reversed: append the event again instead",
      );
      need(
        e.accountId === original.accountId &&
          e.type === original.type &&
          e.contractId === original.contractId &&
          e.quantity === original.quantity &&
          e.side === original.side,
        "a reversal repeats the original's account, type, contract, side and quantity",
      );
      need(near(e.amount, -original.amount), "a reversal carries the opposite amount");
    }
    return out;
  }
  const q = e.quantity ?? 0;
  if (e.type === "deposit") need(e.amount > 0, "a deposit is cash in");
  if (e.type === "withdrawal") need(e.amount < 0, "a withdrawal is cash out");
  if (e.type === "fill") {
    need(e.contractId !== null && e.side !== null, "a fill names its contract and side");
    need(q > 0 && e.price !== null && e.price >= 0, "a fill has a quantity and a price");
    const cash = q * (e.price ?? 0) * (e.side === "buy" ? -1 : 1);
    need(
      near(e.amount, cash),
      "a fill's amount is its quantity × price, out for a buy and in for a sell",
    );
  }
  if (e.type === "fee") need(e.amount <= 0, "a fee is cash out");
  if (e.type === "settlement" || e.type === "refund") {
    need(e.contractId !== null, `a ${e.type} names its contract`);
    need(e.amount >= 0, `a ${e.type} is cash in`);
  }
  if (e.type === "settlement") need(q > 0, "a settlement says how many contracts it paid");
  if (e.type === "transfer" || e.type === "adjustment")
    need(e.amount !== 0, `a ${e.type} moves an amount`);
  if (e.type === "adjustment") {
    need(e.source === "manual", "an adjustment is the owner's action");
    need(Boolean(e.note), "an adjustment needs a note");
  }
  if (e.estimated) need(e.type === "fee", "only a fee can be estimated");
  return out;
}

/**
 * The event that reverses another.
 * @param of the event to correct
 * @param note why
 * @param venueTime when the correction applies (the original's time by default, so past balances are corrected too)
 */
export function reversal(
  of: LedgerEvent,
  note: string,
  venueTime: number = of.venueTime,
): NewEvent {
  return {
    accountId: of.accountId,
    venue: of.venue,
    type: of.type,
    contractId: of.contractId,
    side: of.side,
    quantity: of.quantity,
    price: of.price,
    amount: -of.amount + 0,
    currency: of.currency,
    venueTime,
    source: of.source,
    venueRecordId: null,
    reverses: of.id,
    estimated: of.estimated,
    note,
    links: of.links,
  };
}

/**
 * The actual fee replacing an estimated one: the estimate is reversed and the venue's fee appended.
 * @param estimate the estimated fee event
 * @param actual the venue's fee event
 */
export function replaceEstimate(estimate: LedgerEvent, actual: NewEvent): [NewEvent, NewEvent] {
  return [
    reversal(estimate, "replaced by the venue's actual fee"),
    { ...actual, estimated: false },
  ];
}

/** Events at or before a time, in the order they apply: venue time, then ledger id. */
export function asOf<T extends LedgerEvent>(events: readonly T[], t: number): T[] {
  return events
    .filter((e) => e.venueTime <= t)
    .sort((a, b) => a.venueTime - b.venueTime || a.id - b.id);
}
