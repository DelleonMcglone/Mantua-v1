/**
 * One writer at a time on the paper order book. Placing an order (check the
 * limits, then record it), saving an engine run (order states, fills and
 * ledger events) and resetting an account each take the mode's turn: a
 * transaction holding an advisory lock. So no order is checked against a portfolio another order
 * is about to change, and an order's capacity never leaves the order log
 * before the holding is in the ledger. The lock ends with the transaction.
 */

import { desc, eq, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simOrders, simRuns } from "../../db/schema/paper-trading.ts";
import type { Mode } from "./types.ts";

/** The Postgres error code, which the client library may wrap in causes. */
const causeCode = (e: unknown): unknown =>
  e instanceof Error ? ((e as { code?: unknown }).code ?? causeCode(e.cause)) : undefined;

/** How long to wait for the turn; past it the caller fails and nothing is written. */
const WAIT = "10s";

/**
 * @param db the Drizzle client, or a transaction (the turn is then held until that one ends)
 * @param mode live paper and replay never wait for each other
 * @param f what to do while holding the turn; if it throws, nothing it wrote is kept
 */
export const paperTurn = <T>(db: DB, mode: Mode, f: (tx: DB) => Promise<T>): Promise<T> =>
  db.transaction(async (tx) => {
    // a process that stalls while holding the turn loses it; a replay is one long transaction
    if (mode === "live_paper")
      await tx.execute(sql`select set_config('idle_in_transaction_session_timeout', '60s', true)`);
    await tx.execute(sql`select set_config('lock_timeout', ${WAIT}, true)`);
    try {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('paper-orders'), hashtext(${mode}))`,
      );
    } catch (e) {
      if (causeCode(e) !== "55P03") throw e;
      throw new Error("the paper order book is busy: nothing was written, try again", { cause: e });
    }
    return f(tx as unknown as DB);
  });

/**
 * The time to read the portfolio at when placing an order: `t`, or the latest order or engine run
 * already recorded when that is later. An order that waited for its turn would otherwise be checked
 * as of a moment before the orders and fills it waited for.
 */
export async function latestPaperTime(db: DB, mode: Mode, t: number): Promise<number> {
  const o = await db
    .select({ at: simOrders.placedAt })
    .from(simOrders)
    .where(eq(simOrders.mode, mode))
    .orderBy(desc(simOrders.placedAt))
    .limit(1);
  const r = await db
    .select({ at: simRuns.toAt })
    .from(simRuns)
    .where(eq(simRuns.mode, mode))
    .orderBy(desc(simRuns.toAt))
    .limit(1);
  return Math.max(t, o.at(0)?.at.getTime() ?? t, r.at(0)?.at.getTime() ?? t);
}
