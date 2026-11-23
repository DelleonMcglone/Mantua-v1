/**
 * Task 027/028 — test-only: a trade preview recorded for an order, as the
 * preview API would record it, so the paper engine's own tests can place
 * orders under the preview rule. Never imported by production code.
 */

import type { DB } from "../../db/client.ts";
import { tradePreviewDecisions, tradePreviews } from "../../db/schema/trade-previews.ts";
import { text } from "../pnl/dec.ts";
import type { OrderRequest } from "./types.ts";

let previews = 0;
/**
 * A Task 028 preview matching an order, as the preview API would record it.
 * @param over `confirmed: false` records it unconfirmed; `expiresAt` sets its expiry
 * @returns its id
 */
export async function confirmedPreview(
  db: DB,
  o: OrderRequest,
  at: number,
  over: { confirmed?: boolean; expiresAt?: number } = {},
): Promise<string> {
  previews += 1;
  const id = `pv-test-${String(previews)}-${String(at)}`;
  await db.insert(tradePreviews).values({
    id,
    createdAt: new Date(at),
    expiresAt: new Date(over.expiresAt ?? at + 60_000),
    settingsVersion: 1,
    accountId: o.accountId,
    contractId: o.contractId,
    side: "yes",
    kind: o.kind,
    quantity: text(o.quantity),
    limitPrice: o.limitPrice === null ? null : text(o.limitPrice),
    call: "Pass",
    preview: {},
    sources: {},
  });
  if (over.confirmed !== false)
    await db.insert(tradePreviewDecisions).values({
      previewId: id,
      at: new Date(at),
      decision: "confirmed",
      size: text(o.quantity),
      acknowledgements: { pass: true },
      reason: "test",
    });
  return id;
}
