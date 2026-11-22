/**
 * Task 020 — the record of calls. Every call is stored with the facts it
 * was made from, the checklist and the rules version, before kickoff. The
 * table is insert-only (a database trigger refuses updates and deletes):
 * a call that changes is a new row, a wait re-assessed at its trigger is
 * a new row linked to the wait, and a wait whose kickoff came first gets
 * an `expiry` row. Nothing here places an order.
 */

import { and, desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import type { Assessment, Facts } from "./types.ts";

export type Kind = "call" | "reassessment" | "expiry";
export interface Recorded {
  id: number;
  kind: Kind;
  previousId: number | null;
  assessment: Assessment;
  facts: Facts;
}

/** What makes two assessments the same call: the call, each item's result, what to check and the wait's trigger. */
const signature = (a: Assessment): string =>
  JSON.stringify([
    a.call,
    a.rulesVersion,
    a.checklist.map((i) => i.result),
    a.toCheck,
    a.wait?.trigger ?? null,
    a.wait?.at ?? null,
    a.reasons,
  ]);

/** The latest row for a contract and side, or null. */
export async function latestCall(
  db: DB,
  contractId: string,
  side: string,
): Promise<Recorded | null> {
  const t = tradeCalls;
  const r = (
    await db
      .select()
      .from(t)
      .where(and(eq(t.contractId, contractId), eq(t.side, side)))
      .orderBy(desc(t.id))
      .limit(1)
  ).at(0);
  return r
    ? {
        id: r.id,
        kind: r.kind as Kind,
        previousId: r.previousId,
        assessment: r.assessment as Assessment,
        facts: r.facts as Facts,
      }
    : null;
}

/**
 * Record a call. A call is only ever recorded before kickoff; an `expiry`
 * row is the one record made at or after it.
 * @returns the new row's id
 * @throws when a call or reassessment is dated at or after kickoff
 */
export async function recordCall(
  db: DB,
  a: Assessment,
  facts: Facts,
  kind: Kind = "call",
  previousId: number | null = null,
): Promise<number> {
  if (kind !== "expiry" && a.asOf >= a.kickoffMs)
    throw new Error("a call is recorded before kickoff, never at or after it");
  const rows = await db
    .insert(tradeCalls)
    .values({
      contractId: a.contractId,
      side: a.side,
      gameId: a.gameId,
      asOf: new Date(a.asOf),
      kickoffAt: new Date(a.kickoffMs),
      kind,
      call: a.call,
      rulesVersion: a.rulesVersion,
      triggerAt: a.wait ? new Date(a.wait.at) : null,
      previousId,
      facts,
      assessment: a,
    })
    .returning({ id: tradeCalls.id });
  return rows.at(0)?.id ?? 0;
}

/**
 * Record a call only when it differs from the latest one for the contract
 * and side, so a call that changes several times before kickoff has every
 * version and an unchanged one is not repeated. A wait that stops being a
 * wait before its trigger (the information arrived early) is recorded as
 * a `reassessment` linked to the wait, like one made at the trigger.
 * @returns the new row's id, or null when nothing changed
 */
export async function recordIfChanged(db: DB, a: Assessment, facts: Facts): Promise<number | null> {
  const last = await latestCall(db, a.contractId, a.side);
  const open = last && last.kind !== "expiry" ? last.assessment : null;
  if (open && signature(open) === signature(a)) return null;
  const endsWait = open?.call === "Wait" && a.call !== "Wait";
  return recordCall(db, a, facts, endsWait ? "reassessment" : "call", last?.id ?? null);
}

/** Waits whose trigger time has come and that have no later row for their contract and side. */
export async function dueWaits(db: DB, now: number): Promise<Recorded[]> {
  const t = tradeCalls;
  const waits = await db.select().from(t).where(eq(t.call, "Wait")).orderBy(desc(t.id));
  const out: Recorded[] = [];
  for (const w of waits) {
    if (w.kind === "expiry" || !w.triggerAt || w.triggerAt.getTime() > now) continue;
    const last = await latestCall(db, w.contractId, w.side);
    if (last?.id === w.id) out.push(last);
  }
  return out;
}
