/**
 * Task 033 — decisions and their steps, insert-only
 * (migration 0057). A decision opens when the user starts looking at a
 * game or opportunity; opening one on the same game and contract while an
 * earlier one is still open resumes it (from any session or device, from
 * the UI or from chat). Every step is appended; nothing is edited.
 */

import { randomUUID } from "node:crypto";
import { asc, desc, eq, gte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { decisionSteps, decisions } from "../../db/schema/decisions.ts";
import { statusOf, type Step, type StepKind } from "./state.ts";

export interface Decision {
  id: string;
  createdMs: number;
  gameId: string;
  contractId: string | null;
  side: "yes" | "no" | null;
  origin: string;
  conversationId: string | null;
}
type Row = typeof decisions.$inferSelect;
const toDecision = (r: Row): Decision => ({
  id: r.id,
  createdMs: r.createdAt.getTime(),
  gameId: r.gameId,
  contractId: r.contractId,
  side: r.side === "no" ? "no" : r.side === "yes" ? "yes" : null,
  origin: r.origin,
  conversationId: r.conversationId,
});

/** @returns the decision, or null */
export async function getDecision(db: DB, id: string): Promise<Decision | null> {
  const r = (await db.select().from(decisions).where(eq(decisions.id, id))).at(0);
  return r ? toDecision(r) : null;
}

/** @returns the decision's steps, oldest first */
export async function stepsOf(db: DB, id: string): Promise<Step[]> {
  const rows = await db
    .select()
    .from(decisionSteps)
    .where(eq(decisionSteps.decisionId, id))
    .orderBy(asc(decisionSteps.id));
  return rows.map((r) => ({
    at: r.at.getTime(),
    kind: r.kind as StepKind,
    actor: r.actor as Step["actor"],
    source: r.source,
    ref: r.ref as Record<string, unknown>,
    summary: r.summary,
    durationMs: r.durationMs,
  }));
}

/**
 * Opens a decision, or resumes the open one on the same game and contract.
 * @param o the game, and the contract and side when known; where it started
 * @returns the decision and whether it was resumed
 */
export async function openDecision(
  db: DB,
  o: {
    gameId: string;
    contractId: string | null;
    side: "yes" | "no" | null;
    origin: string;
    conversationId: string | null;
  },
  now: number,
): Promise<{ decision: Decision; resumed: boolean }> {
  const same = await db
    .select()
    .from(decisions)
    .where(eq(decisions.gameId, o.gameId))
    .orderBy(desc(decisions.createdAt));
  for (const r of same) {
    if (r.contractId !== o.contractId) continue;
    if (statusOf(await stepsOf(db, r.id)) === "open")
      return { decision: toDecision(r), resumed: true };
  }
  const id = `D-${randomUUID()}`;
  await db.insert(decisions).values({
    id,
    createdAt: new Date(now),
    gameId: o.gameId,
    contractId: o.contractId,
    side: o.side,
    origin: o.origin,
    conversationId: o.conversationId,
  });
  await addStep(
    db,
    id,
    {
      kind: "opened",
      actor: "user",
      source: o.origin,
      ref: { gameId: o.gameId, contractId: o.contractId },
      summary: `opened from ${o.origin}`,
      durationMs: null,
    },
    now,
  );
  return { decision: (await getDecision(db, id)) as Decision, resumed: false };
}

/** Appends one step to a decision's timeline. */
export async function addStep(
  db: DB,
  decisionId: string,
  s: Omit<Step, "at">,
  now: number,
): Promise<void> {
  await db.insert(decisionSteps).values({
    decisionId,
    at: new Date(now),
    kind: s.kind,
    actor: s.actor,
    source: s.source,
    ref: s.ref,
    summary: s.summary,
    durationMs: s.durationMs,
  });
}

/** @returns decisions opened since a time, newest first */
export async function recentDecisions(db: DB, sinceMs: number): Promise<Decision[]> {
  const rows = await db
    .select()
    .from(decisions)
    .where(gte(decisions.createdAt, new Date(sinceMs)))
    .orderBy(desc(decisions.createdAt));
  return rows.map(toDecision);
}
