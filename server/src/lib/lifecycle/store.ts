/**
 * Task 010 — the lifecycle log and the shadow run log in the database.
 * Events are read in id order and replayed; a command is appended inside a
 * transaction holding a per-slot advisory lock, re-reading the log first,
 * so two commands can never interleave and an invalid one is refused
 * before it is written. The database stamps every row's time.
 */

import { asc, eq, gte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  modelLifecycleEvents,
  shadowRuns,
  type LifecycleRow,
  type ShadowRunRow,
} from "../../db/schema/lifecycle.ts";
import { command, type CommandInput } from "./commands.ts";
import { replay, servingOf } from "./events.ts";
import { STORE_SERVED } from "./serving-forecast.ts";
import { PRODUCTION_ESTIMATOR, type Serving } from "./slot-read.ts";
import type { EventKind, LifecycleEvent } from "./types.ts";

/** Models the serving path can run (lib/lifecycle/serving.ts): the estimator,
 *  and the models served from their stored current forecast. */
export const SERVABLE: ReadonlySet<string> = new Set([PRODUCTION_ESTIMATOR, ...STORE_SERVED]);

export const toEvent = (r: LifecycleRow): LifecycleEvent => ({
  slot: r.slot,
  kind: r.kind as EventKind,
  model: r.model,
  version: r.version,
  actor: r.actor,
  at: r.createdAt.toISOString(),
  reason: r.reason,
  evidence: r.evidence,
  approval:
    r.approvalBy && r.approvalStatement
      ? { by: r.approvalBy, statement: r.approvalStatement }
      : null,
  frozenHash: r.frozenHash,
});

export async function readEvents(db: DB, slot: string): Promise<LifecycleEvent[]> {
  const rows = await db
    .select()
    .from(modelLifecycleEvents)
    .where(eq(modelLifecycleEvents.slot, slot))
    .orderBy(asc(modelLifecycleEvents.id));
  return rows.map(toEvent);
}

/** What the slot serves now, from the log. */
export async function readServing(db: DB, slot: string): Promise<Serving> {
  return servingOf(replay(await readEvents(db, slot)), slot);
}

/** Validates the command against the current log and appends it; throws (writing nothing) when invalid. */
export async function appendEvent(db: DB, i: CommandInput): Promise<LifecycleEvent> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lifecycle:${i.slot}`}))`);
    const events = (
      await tx
        .select()
        .from(modelLifecycleEvents)
        .where(eq(modelLifecycleEvents.slot, i.slot))
        .orderBy(asc(modelLifecycleEvents.id))
    ).map(toEvent);
    const e = command(events, i, SERVABLE);
    await tx.insert(modelLifecycleEvents).values({
      slot: e.slot,
      kind: e.kind,
      model: e.model,
      version: e.version,
      actor: e.actor,
      reason: e.reason,
      evidence: e.evidence,
      approvalBy: e.approval?.by ?? null,
      approvalStatement: e.approval?.statement ?? null,
      frozenHash: e.frozenHash,
    });
    return e;
  });
}

export async function recordRuns(db: DB, rows: readonly ShadowRunRow[]): Promise<void> {
  if (rows.length) await db.insert(shadowRuns).values([...rows]);
}

export async function readRuns(db: DB, since: Date) {
  return db
    .select()
    .from(shadowRuns)
    .where(gte(shadowRuns.createdAt, since))
    .orderBy(asc(shadowRuns.createdAt));
}
