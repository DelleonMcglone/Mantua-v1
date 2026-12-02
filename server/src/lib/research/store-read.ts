/**
 * Task 030 — reading findings back: the latest version of every finding
 * linked to a set of games, as recorded at or before a time.
 */

import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { researchFindings, researchSummaries } from "../../db/schema/research.ts";
import type { Importance } from "./rules.ts";
import type { Entities, Finding, FindingSource, InMantua, Priced } from "./types.ts";

export type Stored = Finding & { importance: Importance; recordedMs: number };

type Row = typeof researchFindings.$inferSelect;
const toStored = (r: Row): Stored => ({
  key: r.key,
  version: r.version,
  status: r.status === "retracted" ? "retracted" : "active",
  claim: r.claim,
  type: r.type as Finding["type"],
  entities: r.entities as Entities,
  publishedMs: r.publishedAt.getTime(),
  retrievedMs: r.retrievedAt.getTime(),
  sources: r.sources as FindingSource[],
  statusClass: r.statusClass,
  inMantua: r.inMantua as InMantua,
  priced: r.priced as Priced,
  importance: r.importance as Importance,
  recordedMs: r.recordedAt.getTime(),
});

/**
 * @param gameIds canonical games
 * @param asOfMs only versions recorded at or before this time
 * @returns the latest version of every finding linked to any of the games
 */
export async function latestFindings(
  db: DB,
  gameIds: readonly string[],
  asOfMs = Number.MAX_SAFE_INTEGER,
): Promise<Stored[]> {
  if (gameIds.length === 0) return [];
  const t = researchFindings;
  const any = sql.join(
    gameIds.map((g) => sql`${t.entities} @> ${JSON.stringify({ gameIds: [g] })}::jsonb`),
    sql` OR `,
  );
  const rows = await db
    .select()
    .from(t)
    .where(sql`(${any}) AND ${t.recordedAt} <= ${new Date(Math.min(asOfMs, 8.64e15))}`);
  const best = new Map<string, Row>();
  for (const r of rows) if ((best.get(r.key)?.version ?? 0) < r.version) best.set(r.key, r);
  return [...best.values()].map(toStored).sort((a, b) => a.publishedMs - b.publishedMs);
}

/** Every stored finding version, oldest first: for the evaluation. */
export async function allVersions(db: DB): Promise<Stored[]> {
  const rows = await db.select().from(researchFindings).orderBy(researchFindings.id);
  return rows.map(toStored);
}

/** Every stored summary's sentences: for the evaluation. */
export async function allSummaries(db: DB): Promise<{ text: string; findingIds: string[] }[][]> {
  const rows = await db.select().from(researchSummaries);
  return rows.map((r) => r.sentences as { text: string; findingIds: string[] }[]);
}

/** Finding versions recorded in (sinceMs, untilMs], oldest first: Task 031's news stream. */
export async function versionsRecordedBetween(db: DB, sinceMs: number, untilMs: number): Promise<Stored[]> {
  const t = researchFindings;
  const rows = await db
    .select()
    .from(t)
    .where(sql`${t.recordedAt} > ${new Date(sinceMs)} AND ${t.recordedAt} <= ${new Date(untilMs)}`)
    .orderBy(t.id);
  return rows.map(toStored);
}
