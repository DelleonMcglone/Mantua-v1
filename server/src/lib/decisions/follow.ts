/**
 * Task 033 — keeping a decision's timeline current when its preview moves
 * on outside the flow page (the preview screen, or chat handing a preview
 * to it): a refreshed or edited preview is recorded as the decision's new
 * preview, and a paper order placed from it as the decision's order. Both
 * are found through the preview id a decision step recorded; a preview no
 * decision made is left alone.
 */

import type { DB } from "../../db/client.ts";
import { decisionOfPreview } from "./links.ts";
import { addStep } from "./store.ts";

/**
 * @param db the Drizzle client
 * @param oldId the preview that was refreshed or edited
 * @param next the new preview's id, size and call
 * @param now unix ms
 */
export async function followRefresh(
  db: DB,
  oldId: string,
  next: { id: string; size: number; call: string },
  now: number,
): Promise<void> {
  const d = await decisionOfPreview(db, oldId);
  if (!d) return;
  await addStep(
    db,
    d,
    {
      kind: "preview",
      actor: "user",
      source: "Task 028",
      ref: { previewId: next.id, replaces: oldId },
      summary: `preview ${next.id} replaces ${oldId}: ${String(next.size)} contracts, call ${next.call}`,
      durationMs: null,
    },
    now,
  );
}

/**
 * @param db the Drizzle client
 * @param previewId the confirmed preview
 * @param r what the confirmation did (Task 028)
 * @param now unix ms
 */
export async function followConfirm(
  db: DB,
  previewId: string,
  r: { status: string; orderId?: string; reasons: string[] },
  now: number,
): Promise<void> {
  if (r.status !== "placed" && r.status !== "rejected") return;
  const d = await decisionOfPreview(db, previewId);
  if (!d) return;
  await addStep(
    db,
    d,
    {
      kind: "paper_order",
      actor: "user",
      source: "Task 027",
      ref: { previewId, orderId: r.orderId ?? null, status: r.status },
      summary: `paper order ${r.orderId ?? "—"} ${r.status}${r.reasons.length ? `: ${r.reasons.join("; ")}` : ""}`,
      durationMs: null,
    },
    now,
  );
}
