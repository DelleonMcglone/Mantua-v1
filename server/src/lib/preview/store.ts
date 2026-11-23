/**
 * Task 028 — recording previews and decisions (migration 0053). Every
 * preview, expired and refreshed ones included, is stored whole with the
 * source snapshot its numbers came from; every decision on one is its own
 * row. Both tables are insert-only: nothing recorded is ever changed.
 */

import { asc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { tradePreviewDecisions, tradePreviews } from "../../db/schema/trade-previews.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Preview } from "./types.ts";

const dec = (x: number | null): string | null => (x === null ? null : x.toFixed(6));

export type Decision = "confirmed" | "edited" | "refreshed" | "abandoned" | "blocked";

/** Record a preview with its source snapshot. */
export async function insertPreview(db: DB, p: Preview, s: SourceSnapshot): Promise<void> {
  await db.insert(tradePreviews).values({
    id: p.id,
    createdAt: new Date(p.createdAt),
    expiresAt: new Date(p.expiresAt),
    settingsVersion: p.settingsVersion,
    accountId: p.input.accountId,
    contractId: p.input.contractId,
    side: p.input.side,
    kind: p.input.kind,
    quantity: p.input.size.toFixed(6),
    limitPrice: dec(p.input.limitPrice),
    call: p.call,
    worstPrice: dec(s.executable.worstPrice),
    specVersion: s.ids.specVersion,
    bookSnapshotId: s.ids.bookSnapshotId,
    preview: p,
    sources: s,
    refreshedFrom: p.refreshedFrom,
  });
}

/**
 * Record a decision on a preview.
 * @param d who decided what, when, at which size, with which acknowledgements, and the preview that followed
 */
export async function insertDecision(
  db: DB,
  d: {
    previewId: string;
    at: number;
    decision: Decision;
    size: number;
    limitPrice: number | null;
    acknowledgements: Record<string, unknown>;
    reason: string;
    nextPreviewId?: string;
  },
): Promise<void> {
  await db.insert(tradePreviewDecisions).values({
    previewId: d.previewId,
    at: new Date(d.at),
    decision: d.decision,
    size: d.size.toFixed(6),
    limitPrice: dec(d.limitPrice),
    acknowledgements: d.acknowledgements,
    reason: d.reason,
    nextPreviewId: d.nextPreviewId ?? null,
  });
}

/** @returns the stored preview, its snapshot and the worst price and spec version it froze, or null */
export async function getPreview(db: DB, id: string) {
  const r = (await db.select().from(tradePreviews).where(eq(tradePreviews.id, id))).at(0);
  if (!r) return null;
  return {
    preview: r.preview as Preview,
    sources: r.sources as SourceSnapshot,
    frozen: {
      expiresAt: r.expiresAt.getTime(),
      worstPrice: r.worstPrice === null ? null : Number(r.worstPrice),
      specVersion: r.specVersion,
      call: r.call,
    },
  };
}

/** Every decision on a preview, in order. */
export async function decisionsOf(db: DB, id: string) {
  return db
    .select()
    .from(tradePreviewDecisions)
    .where(eq(tradePreviewDecisions.previewId, id))
    .orderBy(asc(tradePreviewDecisions.id));
}
