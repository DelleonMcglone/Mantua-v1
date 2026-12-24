/**
 * Task 022 — marks from stored data. The exit side is Task 012's
 * `get_executable_price` for selling the position's quantity; the exit
 * fee is Task 016's fee on those fills under the schedule and fee type in
 * force; the market's status is Task 012's; a settled market's payout is
 * Task 013's. When the book is stale the last stored book gives the last
 * good value, with its time. Read-only.
 */

import { and, eq, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { getSpec } from "../contract-spec/store.ts";
import { orderFee } from "../costs/fees.ts";
import { paramsFor, scheduleAt } from "../costs/schedule.ts";
import { versionsOf } from "../costs/store.ts";
import type { ExecutablePrice } from "../venue-data/executable.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { markKey, markPosition, type Mark, type MarkKey, type Quote } from "./mark.ts";
import { statusAt } from "./read.ts";
import type { LedgerPosition } from "./types.ts";

type Status = "open" | "paused" | "closed" | "settled" | "unknown";

/**
 * @param db the Drizzle client
 * @param position a held position
 * @param asOf unix ms
 */
export async function markAt(db: DB, position: LedgerPosition, asOf: number): Promise<Mark> {
  const id = position.contractId;
  const [view, status, spec, versions, settled] = await Promise.all([
    getExecutablePrice(db, id, "sell", position.quantity, asOf),
    statusAt(db, [id], asOf),
    getSpec(db, id, asOf),
    versionsOf(db, position.venue),
    db
      .select({ payout: contractSettlements.actualPayout })
      .from(contractSettlements)
      .where(
        and(
          eq(contractSettlements.contractId, id),
          lte(contractSettlements.settledAt, new Date(asOf)),
        ),
      ),
  ]);
  const v = scheduleAt(versions, asOf);
  const ref = spec?.spec.trading.feeScheduleRef;
  const params = v ? paramsFor(v, ref?.status === "known" ? ref.value : null) : null;
  const quote = (p: ExecutablePrice | null, at: number | null): Quote | null =>
    p && at !== null
      ? {
          at,
          mid: p.mid,
          proceeds: p.averagePrice === null ? null : p.notionalUsd,
          filled: p.filledContracts,
          fee: params?.ok ? orderFee(params.params, p.fills, "taker") : null,
        }
      : null;
  const s = status.get(id);
  const payout = settled.at(0)?.payout;
  return markPosition({
    position,
    asOf,
    marketStatus: (s ?? "unknown") as Status,
    stale: view?.stale ?? true,
    staleReasons: view ? view.staleReasons : ["unknown contract"],
    quote: quote(view?.result ?? null, view?.bookReceivedAt ?? null),
    lastGood: quote(view?.lastKnown ?? null, view?.bookReceivedAt ?? null),
    payout: payout === undefined ? null : Number(payout),
  });
}

/** Marks for several positions, by account and contract (`markKey`): each values its own quantity. */
export async function marksAt(
  db: DB,
  positions: readonly LedgerPosition[],
  asOf: number,
): Promise<Map<MarkKey, Mark>> {
  const out = new Map<MarkKey, Mark>();
  for (const p of positions)
    if (p.quantity > 0) out.set(markKey(p.accountId, p.contractId), await markAt(db, p, asOf));
  return out;
}
