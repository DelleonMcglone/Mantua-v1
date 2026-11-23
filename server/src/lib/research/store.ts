/**
 * Task 030 — writing and reading the research tables (migration 0054),
 * insert-only. Records keep metadata, a default excerpt and a hash of
 * the text, never the text. Findings are read back as the latest version
 * of each key for a set of games.
 */

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  researchActions,
  researchConflicts,
  researchFindings,
  researchRecords,
  researchSummaries,
} from "../../db/schema/research.ts";
import type { Conflict } from "./conflicts.ts";
import { defaultExcerpt } from "./excerpt.ts";
import type { Action, Importance } from "./rules.ts";
import type { Summary } from "./summary.ts";
import type { Entities, Finding, FindingSource, InMantua, Priced, SourceRecord } from "./types.ts";

export type Stored = Finding & { importance: Importance; recordedMs: number };

/**
 * @param db the Drizzle client
 * @param runId the run
 * @param records the records retrieved in the run
 * @param suspicious ids whose text looked like an instruction
 */
export async function saveRecords(
  db: DB,
  runId: string,
  records: readonly SourceRecord[],
  suspicious: ReadonlySet<string>,
): Promise<void> {
  if (records.length === 0) return;
  await db
    .insert(researchRecords)
    .values(
      records.map((r) => ({
        recordId: r.id,
        revision: r.revision.slice(0, 200),
        runId,
        sourceId: r.sourceId,
        feed: r.feed,
        url: r.url,
        outlet: r.outlet,
        tier: r.tier,
        publishedAt: new Date(r.publishedMs),
        retrievedAt: new Date(r.retrievedMs),
        status: r.status?.slice(0, 40) ?? null,
        excerpt: suspicious.has(r.id)
          ? "(withheld: instruction-like text)"
          : defaultExcerpt(r.text),
        contentHash: createHash("sha256").update(r.text).digest("hex"),
        paywalled: r.paywalled,
        suspicious: suspicious.has(r.id),
      })),
    )
    .onConflictDoNothing();
}

/** @param findings new versions, each with its importance */
export async function saveFindings(
  db: DB,
  runId: string,
  findings: readonly (Finding & { importance: Importance })[],
): Promise<void> {
  if (findings.length === 0) return;
  await db.insert(researchFindings).values(
    findings.map((f) => ({
      key: f.key,
      version: f.version,
      runId,
      status: f.status,
      claim: f.claim,
      type: f.type,
      entities: f.entities,
      publishedAt: new Date(f.publishedMs),
      retrievedAt: new Date(f.retrievedMs),
      sources: f.sources,
      statusClass: f.statusClass,
      importance: f.importance,
      inMantua: f.inMantua,
      priced: f.priced,
    })),
  );
}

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

/** Conflicts, the summary and the rule actions of one run. */
export async function saveOutcome(
  db: DB,
  runId: string,
  conflicts: readonly Conflict[],
  summaries: readonly { kind: "game" | "slate"; gameIds: string[]; summary: Summary }[],
  actions: readonly Action[],
): Promise<void> {
  if (conflicts.length > 0)
    await db.insert(researchConflicts).values(
      conflicts.map((c) => ({
        runId,
        keyA: c.keys[0],
        versionA: c.versions[0],
        keyB: c.keys[1],
        versionB: c.versions[1],
        playerId: c.playerId,
        gameId: c.gameId,
        status: c.status,
        preferred: c.preferred,
        why: c.why,
      })),
    );
  if (summaries.length > 0)
    await db.insert(researchSummaries).values(
      summaries.map((s) => ({
        runId,
        kind: s.kind,
        gameIds: s.gameIds,
        writer: s.summary.writer,
        model: s.summary.model,
        promptVersion: s.summary.promptVersion,
        sentences: s.summary.sentences,
        rejected: s.summary.rejected,
      })),
    );
  if (actions.length > 0)
    await db.insert(researchActions).values(
      actions.map((a) => ({
        runId,
        rule: a.rule,
        kind: a.kind,
        findingKey: a.findingKey,
        gameId: a.gameId,
        contractId: "contractId" in a ? a.contractId : null,
        side: "side" in a ? a.side : null,
        detail: a,
      })),
    );
}
