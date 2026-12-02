/**
 * Task 030 — writing records and findings (migration 0054), insert-only.
 * Records keep metadata, a default excerpt and a hash of the text, never
 * the text. Reads are in store-read.ts, a run's outcome in
 * store-outcome.ts.
 */

import { createHash } from "node:crypto";
import type { DB } from "../../db/client.ts";
import { researchFindings, researchRecords } from "../../db/schema/research.ts";
import { defaultExcerpt } from "./excerpt.ts";
import type { Importance } from "./rules.ts";
import type { Finding, SourceRecord } from "./types.ts";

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
