/**
 * Paper buys that were accepted although, with the orders then outstanding
 * counted, they did not fit the exposure limits. Until the correction of
 * 2026-12-24 outstanding orders were not counted. Each accepted live paper
 * buy is checked again as of its own placement: the ledger, the orders
 * recorded before it, the limits and the odds of that moment. Also lists
 * orders whose recorded fills and ledger fills differ, and orders whose
 * placement never finished. It only reads:
 * nothing recorded is changed, and no order is cancelled.
 */

import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { ledgerEvents } from "../../db/schema/portfolio-ledger.ts";
import { micro, num, text, ZERO } from "../pnl/dec.ts";
import { exposureOf } from "./context-read.ts";
import { ordersOf } from "./orders-read.ts";
import { reserveOf } from "./outstanding.ts";

export interface AuditedOrder {
  orderId: string;
  accountId: string;
  contractId: string;
  placedAt: string;
  state: string;
  quantity: string;
  filled: string;
  /** Dollars other outstanding buys took of the limits at the placement; null when not known. */
  outstandingUsd: number | null;
  reasons: readonly string[];
}

/** @returns the accepted buys that did not fit, those that could not be checked, and fills that do not match */
export async function auditExposure(db: DB) {
  const orders = await ordersOf(db, "live_paper");
  const over: AuditedOrder[] = [];
  const unknown: AuditedOrder[] = [];
  const accepted = orders.filter(
    ({ order: o }) => o.side === "buy" && o.state !== "rejected" && o.state !== "new",
  );
  // ids are the order of recording; a request from an earlier moment was still checked after them
  let asOf = 0;
  for (const { row, order: o } of accepted.sort((a, b) => a.row.id - b.row.id)) {
    asOf = Math.max(asOf, o.placedAt);
    const reserve = reserveOf(row.checks);
    const price = reserve === null || reserve <= ZERO ? null : num(reserve) / num(o.quantity);
    const x = await exposureOf(db, o.venue, o, o.placedAt, asOf, price, row.id);
    if (x?.ok) continue;
    const found: AuditedOrder = {
      orderId: o.id,
      accountId: o.accountId,
      contractId: o.contractId,
      placedAt: new Date(o.placedAt).toISOString(),
      state: o.state,
      quantity: text(o.quantity),
      filled: text(o.filled),
      outstandingUsd: x?.outstandingUsd ?? null,
      reasons: x?.reasons ?? ["the exposure check could not be read"],
    };
    // the check itself ran only when it says what was outstanding
    (x?.outstandingUsd === undefined ? unknown : over).push(found);
  }
  const id = sql<string>`${ledgerEvents.links}->'paper'->>'orderId'`;
  const rows = await db
    .select({ id, quantity: sql<string>`sum(${ledgerEvents.quantity})` })
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.type, "fill"), eq(ledgerEvents.source, "paper")))
    .groupBy(id);
  const ledger = new Map(rows.map((r) => [r.id, micro(r.quantity)]));
  const mismatched = orders
    .filter(({ order: o }) => o.filled !== (ledger.get(o.id) ?? ZERO))
    .map(({ order: o }) => ({
      orderId: o.id,
      state: o.state,
      filled: text(o.filled),
      inLedger: text(ledger.get(o.id) ?? ZERO),
    }));
  // a placement that stopped halfway: never accepted, never works, holds nothing
  const undecided = orders.filter((x) => x.order.state === "new").map((x) => x.order.id);
  return {
    orders: orders.length,
    buysChecked: accepted.length,
    over,
    unknown,
    mismatched,
    undecided,
  };
}
export type ExposureAudit = Awaited<ReturnType<typeof auditExposure>>;

/** The audit as a page. */
export function renderExposureAudit(a: ExposureAudit, at: string): string {
  const list = (xs: readonly AuditedOrder[]) =>
    xs.length === 0
      ? ["None."]
      : xs.map(
          (x) =>
            `- order ${x.orderId} (${x.accountId}, ${x.placedAt}, ${x.state}, ${x.filled} of ${x.quantity} filled; other outstanding buys ${x.outstandingUsd === null ? "not known" : `${x.outstandingUsd.toFixed(2)} dollars`}): ${x.reasons.join("; ")}`,
        );
  return [
    "# SIMULATED — paper buys and the exposure limits",
    "",
    `Read ${at}. ${String(a.buysChecked)} accepted buys of ${String(a.orders)} live paper orders, each checked as of its placement with the orders outstanding then. Nothing was changed.`,
    "",
    `## Did not fit the limits (${String(a.over.length)})`,
    "",
    ...list(a.over),
    "",
    `## Could not be checked (${String(a.unknown.length)})`,
    "",
    ...list(a.unknown),
    "",
    `## Fills that differ from the ledger (${String(a.mismatched.length)})`,
    "",
    ...(a.mismatched.length === 0
      ? ["None."]
      : a.mismatched.map(
          (x) =>
            `- order ${x.orderId} (${x.state}): ${x.filled} filled, ${x.inLedger} in the ledger`,
        )),
    "",
    `## Recorded but never accepted or rejected (${String(a.undecided.length)})`,
    "",
    a.undecided.length === 0 ? "None." : `Orders ${a.undecided.join(", ")}.`,
    "",
  ].join("\n");
}
