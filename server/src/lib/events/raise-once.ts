/**
 * One operator alert for a key, in the event monitor's own store, so it shows
 * on `/ops/events`. For what is not a monitored event: model usage
 * (`agent-infra/usage-store.ts`) and what an operator capability did
 * (`ops-activity.ts`). It loads neither of them.
 *
 * The pool behind the database handed in must give each client an `error`
 * handler, as `db/client.ts` does (see `usage-store.ts`).
 */

import { createHash } from "node:crypto";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { DB } from "../../db/client.ts";
import { monitorAlerts } from "../../db/schema/event-alerts.ts";
import * as schema from "../../db/schema/index.ts";
import type { Alert } from "./alerts.ts";
import { saveAlerts, saveDelivery } from "./store.ts";

/** As in `deliver.ts`, which is not imported: it reads the environment. */
const OPERATOR = "operator";

export type OperatorAlert = Pick<
  Alert,
  "priority" | "title" | "happened" | "affects" | "mantuaDid"
>;

/** Longer than any statement here needs; a pool with a short `query_timeout` gets half of that. */
const STATEMENT_LIMIT_MS = 2_000;
/** A process frozen while it holds the lock loses it after this long. */
const IDLE_LIMIT_MS = 10_000;

/**
 * Runs a transaction that can never leave its connection in the pool still
 * open. If a statement outlasts the pool's client-side `query_timeout`, the
 * rollback queues behind it and times out too; the connection would then go
 * back with the transaction open, and later writes on it would report
 * success and never be committed (see `reserveSpendIntent`). So the server
 * gives up first, and a connection that saw any error is closed, not reused.
 */
async function isolated<T>(db: DB, work: (tx: DB) => Promise<T>): Promise<T> {
  const pool = db.$client;
  const clientMs = pool.options.query_timeout ?? 0;
  const limitMs =
    clientMs > 0
      ? Math.max(1, Math.min(STATEMENT_LIMIT_MS, Math.floor(clientMs / 2)))
      : STATEMENT_LIMIT_MS;
  const client = await pool.connect();
  let failed = true;
  try {
    const result = await drizzle({ client, schema }).transaction(
      async (tx) => {
        await tx.execute(
          sql`select set_config('statement_timeout', ${String(limitMs)}, true), set_config('idle_in_transaction_session_timeout', ${String(IDLE_LIMIT_MS)}, true)`,
        );
        return work(tx as unknown as DB);
      },
      // Each read must see what the lock's last holder committed.
      { isolationLevel: "read committed" },
    );
    failed = false;
    return result;
  } finally {
    client.release(failed);
  }
}

/**
 * "raised": by this call. "known": it was raised before. "busy": another run
 * is raising it now; it is not known to be raised, so a later run must ask
 * again. If that other run fails and nothing asks again, the alert is lost.
 */
export type AlertOutcome = "raised" | "known" | "busy";

/** A clock may run ahead by this much; an alert dated later than that does not count. */
const CLOCK_SKEW_MS = 60_000;

/**
 * Raises an operator alert unless one with this key was raised already (with
 * `windowMs`, within that long before `nowMs`). Runs at the same moment raise
 * one: the lock belongs to this key alone, and none waits for it.
 *
 * @param link where the alert points. Never the bare `/ops/events`: the monitor
 *   reads a recent alert with that link as "already told that detection is
 *   behind" and stays silent.
 */
export async function raiseOnce(
  db: DB,
  key: string,
  alert: OperatorAlert,
  link: string,
  nowMs: number,
  windowMs?: number,
): Promise<AlertOutcome> {
  const runId = `MU-${createHash("sha256").update(key).digest("hex").slice(0, 36)}`;
  return isolated(db, async (tx) => {
    const lock = await tx.execute<{ got: boolean }>(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${runId}, 0)) as got`,
    );
    if (!lock.rows[0]?.got) return "busy";
    const t = monitorAlerts;
    const before = await tx
      .select({ id: t.id })
      .from(t)
      .where(
        and(
          eq(t.userId, OPERATOR),
          eq(t.runId, runId),
          ...(windowMs === undefined
            ? []
            : [
                gte(t.createdAt, new Date(nowMs - windowMs)),
                lte(t.createdAt, new Date(nowMs + CLOCK_SKEW_MS)),
              ]),
        ),
      )
      .limit(1);
    if (before.length > 0) return "known";
    const made: Alert = {
      ...alert,
      userId: OPERATOR,
      gameIds: [],
      eventIds: [],
      link,
      createdMs: nowMs,
      deliverAfterMs: nowMs,
      mode: "new",
    };
    for (const id of await saveAlerts(tx, runId, [made]))
      await saveDelivery(tx, id, "in_app", nowMs, "shown", "listed in the app");
    return "raised";
  });
}
