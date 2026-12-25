/**
 * The model usage table (migration 0092): writing a record, reading totals,
 * and the operator alerts about them. Alerts go through the event monitor's
 * own store, so they show on `/ops/events`. The database is handed in.
 *
 * An alert is therefore a row in the same database as the records: while the
 * database is down none can be raised, and the server log is the only sign.
 *
 * The pool behind the database handed in must give each client an `error`
 * handler, as `db/client.ts` does. An alert holds a client for a transaction,
 * and a connection dropped in that time emits `error` on it: with no handler
 * that ends the process. A script with its own pool must add one.
 */

import { createHash } from "node:crypto";
import { and, eq, gte, lt, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { DB } from "../../db/client.ts";
import { monitorAlerts } from "../../db/schema/event-alerts.ts";
import * as schema from "../../db/schema/index.ts";
import { modelUsage } from "../../db/schema/model-usage.ts";
import type { Alert } from "../events/alerts.ts";
import { saveAlerts, saveDelivery } from "../events/store.ts";
import type { UsageRow } from "./usage-record.ts";
import {
  createUsageRecorder,
  type UsageRecorder,
  type UsageRecorderOptions,
} from "./usage-recorder.ts";

/** As in `events/deliver.ts`, which is not imported: it reads the environment. */
const OPERATOR = "operator";

/** Stores one call. The same call id again stores nothing. */
export async function saveUsage(db: DB, row: UsageRow): Promise<void> {
  await db.insert(modelUsage).values(row).onConflictDoNothing({ target: modelUsage.callId });
}

export type UsageAlert = Pick<Alert, "priority" | "title" | "happened" | "affects" | "mantuaDid">;

/**
 * Not the bare `/ops/events` link: the monitor reads a recent alert with
 * that link as "already told that detection is behind" and stays silent.
 */
export const USAGE_ALERT_LINK = "/ops/events?about=model-usage";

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
 * one: the lock belongs to this key alone, and none waits for it. `link` is
 * for what is not about model usage (`preview/portfolio-change-activity.ts`).
 */
export async function alertOnce(
  db: DB,
  key: string,
  alert: UsageAlert,
  nowMs: number,
  windowMs?: number,
  link: string = USAGE_ALERT_LINK,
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

const HOUR_MS = 3_600_000;

/** Tells the operator that usage records are being lost: at most once an hour. */
export const alertRecordsLost = (db: DB, nowMs: number): Promise<AlertOutcome> =>
  alertOnce(
    db,
    "records-lost",
    {
      priority: "high",
      title: "High priority: model usage records are not being saved",
      happened: ["a record of a model call could not be written, or not in time"],
      affects: ["model spend totals and the budget alert, which may now read too low"],
      mantuaDid: ["answered the request as usual; the server log has the kind of error"],
    },
    nowMs,
    HOUR_MS,
  );

/** @returns a recorder that writes to this database and alerts through it */
export const databaseUsageRecorder = (
  db: DB,
  opts: Omit<UsageRecorderOptions, "write" | "alert">,
): UsageRecorder =>
  createUsageRecorder({
    ...opts,
    write: (row) => saveUsage(db, row),
    alert: async () => (await alertRecordsLost(db, opts.now())) !== "busy",
  });

/** From `fromMs` up to, not including, `toMs`, by the time each call was made. */
export interface UsagePeriod {
  fromMs: number;
  toMs: number;
}
const inPeriod = (p: UsagePeriod) =>
  and(gte(modelUsage.calledAt, new Date(p.fromMs)), lt(modelUsage.calledAt, new Date(p.toMs)));

const count = (where = sql`true`) => sql<number>`(count(*) filter (where ${where}))::int`;
const u = modelUsage;
const TOTALS = {
  calls: count(),
  refused: count(sql`${u.outcome} = 'refused'`),
  failed: count(sql`${u.outcome} = 'failed'`),
  /** Calls with no cost: `costUsd` leaves them out, so it is then a lower bound. */
  unpricedCalls: count(sql`${u.costUsd} is null`),
  /** Those of them that may have been billed: an answer came, readable or not, or any count did. */
  unpricedBillable: count(
    sql`${u.costUsd} is null and (${u.outcome} <> 'failed' or ${u.failureKind} = 'malformed_response' or num_nonnulls(${u.inputTokens}, ${u.outputTokens}, ${u.cacheReadTokens}, ${u.cacheWrite5mTokens}, ${u.cacheWrite1hTokens}) > 0)`,
  ),
  /** Calls missing one or more counts: the token sums leave those counts out. */
  incompleteCounts: count(sql`${u.usageStatus} <> 'reported'`),
  // Sums are exact decimal strings; null when nothing was summed.
  inputTokens: sql<string | null>`sum(${u.inputTokens})::text`,
  outputTokens: sql<string | null>`sum(${u.outputTokens})::text`,
  cacheReadTokens: sql<string | null>`sum(${u.cacheReadTokens})::text`,
  cacheWrite5mTokens: sql<string | null>`sum(${u.cacheWrite5mTokens})::text`,
  cacheWrite1hTokens: sql<string | null>`sum(${u.cacheWrite1hTokens})::text`,
  costUsd: sql<string | null>`sum(${u.costUsd})::text`,
};

export interface UsageTotals {
  calls: number;
  refused: number;
  failed: number;
  unpricedCalls: number;
  unpricedBillable: number;
  incompleteCounts: number;
  inputTokens: string | null;
  outputTokens: string | null;
  cacheReadTokens: string | null;
  cacheWrite5mTokens: string | null;
  cacheWrite1hTokens: string | null;
  /** At list prices, over the priced calls only; null when none was priced. */
  costUsd: string | null;
}
export interface UsageGroup extends UsageTotals {
  /** The UTC day, YYYY-MM-DD. */
  day: string;
  surface: string;
  /** Null: the provider named no usable model, as for most failed calls. */
  model: string | null;
}

/** @returns the period's totals over every call */
export async function usageTotal(db: DB, period: UsagePeriod): Promise<UsageTotals> {
  const row = (await db.select(TOTALS).from(u).where(inPeriod(period))).at(0);
  if (row === undefined) throw new Error("the usage total returned no row");
  return row;
}

/** @returns the period's totals by day, surface and model, in that order */
export async function usageByDay(db: DB, period: UsagePeriod): Promise<UsageGroup[]> {
  const day = sql<string>`to_char(${u.calledAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  return db
    .select({ day, surface: u.surface, model: u.model, ...TOTALS })
    .from(u)
    .where(inPeriod(period))
    .groupBy(day, u.surface, u.model)
    .orderBy(day, u.surface, u.model);
}
