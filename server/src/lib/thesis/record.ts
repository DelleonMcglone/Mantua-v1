/**
 * Task 021 — the record of theses. Every version is stored before
 * kickoff with its key inputs and what changed; a new version links to
 * the one before. Each state a thesis moves to is an appended event.
 * Both tables are insert-only (a database trigger refuses updates and
 * deletes): nothing recorded is edited. Nothing here places an order.
 */

import { and, desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { thesisEvents, theses } from "../../db/schema/theses.ts";
import { canMove, type State } from "./lifecycle.ts";
import type { Thesis } from "./types.ts";
import { changes, type Change, type Key } from "./version.ts";

export interface Stored {
  id: number;
  version: number;
  key: Key;
  thesis: Thesis;
}

/** The latest version for a contract and side, or null. */
export async function latestThesis(
  db: DB,
  contractId: string,
  side: string,
): Promise<Stored | null> {
  const t = theses;
  const r = (
    await db
      .select()
      .from(t)
      .where(and(eq(t.contractId, contractId), eq(t.side, side)))
      .orderBy(desc(t.id))
      .limit(1)
  ).at(0);
  return r ? { id: r.id, version: r.version, key: r.key as Key, thesis: r.thesis as Thesis } : null;
}

/** The current state of a contract and side's thesis, with its event's detail; null when there is none. */
export async function stateOf(db: DB, contractId: string, side: string) {
  const e = thesisEvents;
  const r = (
    await db
      .select()
      .from(e)
      .where(and(eq(e.contractId, contractId), eq(e.side, side)))
      .orderBy(desc(e.id))
      .limit(1)
  ).at(0);
  return r ? { state: r.state as State, thesisId: r.thesisId, detail: r.detail } : null;
}

/**
 * Move a thesis to a state, as an appended event on its latest version.
 * @returns the event's id
 * @throws when there is no thesis or the lifecycle does not allow the move
 */
export async function moveTo(
  db: DB,
  contractId: string,
  side: string,
  to: State,
  at: number,
  detail: object = {},
): Promise<number> {
  const last = await latestThesis(db, contractId, side);
  if (!last) throw new Error("no thesis is recorded for this contract and side");
  const from = (await stateOf(db, contractId, side))?.state ?? null;
  if (!canMove(from, to)) throw new Error(`a thesis cannot move from ${String(from)} to ${to}`);
  const rows = await db
    .insert(thesisEvents)
    .values({ contractId, side, thesisId: last.id, state: to, at: new Date(at), detail })
    .returning({ id: thesisEvents.id });
  return rows.at(0)?.id ?? 0;
}

/**
 * Record a thesis version when its key inputs differ from the latest one
 * (or there is none). The first version opens the thesis as a draft; a
 * version after an invalidation re-opens it.
 * @returns the new version with what changed, or null when nothing changed
 * @throws when the thesis failed a check, or is dated at or after kickoff
 */
export async function recordThesis(
  db: DB,
  thesis: Thesis,
  key: Key,
): Promise<{ id: number; version: number; changes: Change[] } | null> {
  if (!thesis.checks.ok) throw new Error("a thesis that fails a check is never recorded");
  if (thesis.asOf >= thesis.kickoffMs)
    throw new Error("a thesis is recorded before kickoff, never at or after it");
  const last = await latestThesis(db, thesis.contractId, thesis.side);
  const moved = last ? changes(last.key, key) : [];
  const state = (await stateOf(db, thesis.contractId, thesis.side))?.state ?? null;
  if (last && moved.length === 0 && state !== "invalidated") return null;
  const version = (last?.version ?? 0) + 1;
  const rows = await db
    .insert(theses)
    .values({
      contractId: thesis.contractId,
      side: thesis.side,
      gameId: thesis.gameId,
      asOf: new Date(thesis.asOf),
      kickoffAt: new Date(thesis.kickoffMs),
      version,
      previousId: last?.id ?? null,
      call: thesis.call,
      rulesVersion: thesis.rulesVersion,
      key,
      changes: moved,
      thesis,
    })
    .returning({ id: theses.id });
  if (state === null || state === "invalidated")
    await moveTo(db, thesis.contractId, thesis.side, "draft", thesis.asOf, {
      reason: state === null ? "first version" : "the call came back before kickoff",
    });
  return { id: rows.at(0)?.id ?? 0, version, changes: moved };
}
