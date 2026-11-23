/**
 * Task 028's rule in Task 027: a live paper order needs a confirmed,
 * valid trade preview. The order must name a preview that exists, that
 * the user confirmed, that had not expired at the order's time, that no
 * other order used, and whose account, contract, side, type, size and
 * limit price the order repeats exactly. Replay orders (the configured
 * test set, run in a rolled-back shadow ledger) are the one exception.
 * Stage 3's live orders will use the same rule. Read-only.
 */

import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simOrders } from "../../db/schema/paper-trading.ts";
import { tradePreviewDecisions, tradePreviews } from "../../db/schema/trade-previews.ts";
import { micro } from "../pnl/dec.ts";
import type { Mode, OrderRequest } from "./types.ts";

const NONE = "no trade preview: every paper order needs a confirmed, valid preview (Task 028)";

/**
 * @param db the Drizzle client
 * @param o the order
 * @param t when it is placed
 * @param mode live paper or replay
 * @returns whether a preview is required, and every reason the order's is not valid
 */
export async function previewCheck(
  db: DB,
  o: OrderRequest,
  t: number,
  mode: Mode,
): Promise<{ required: boolean; reasons: string[] }> {
  if (mode === "replay") return { required: false, reasons: [] };
  if (!o.previewId) return { required: true, reasons: [NONE] };
  const p = (await db.select().from(tradePreviews).where(eq(tradePreviews.id, o.previewId))).at(0);
  if (!p) return { required: true, reasons: [`unknown trade preview ${o.previewId}`] };
  const r: string[] = [];
  const confirmed = await db
    .select()
    .from(tradePreviewDecisions)
    .where(
      and(
        eq(tradePreviewDecisions.previewId, p.id),
        eq(tradePreviewDecisions.decision, "confirmed"),
      ),
    );
  if (confirmed.length === 0) r.push("the trade preview was not confirmed");
  if (t > p.expiresAt.getTime())
    r.push(`the trade preview expired at ${p.expiresAt.toISOString()}`);
  const used = await db
    .select({ id: simOrders.id })
    .from(simOrders)
    .where(eq(simOrders.previewId, p.id));
  if (used.length > 0) r.push(`the trade preview was already used by order ${String(used[0].id)}`);
  const lim = (x: string | null) => (x === null ? null : micro(x));
  const differs = [
    p.accountId !== o.accountId && "account",
    p.contractId !== o.contractId && "contract",
    o.side !== "buy" && "side",
    p.kind !== o.kind && "order type",
    micro(p.quantity) !== o.quantity && "size",
    lim(p.limitPrice) !== o.limitPrice && "limit price",
  ].filter((x): x is string => typeof x === "string");
  if (differs.length > 0)
    r.push(`the order does not match its trade preview (${differs.join(", ")})`);
  return { required: true, reasons: r };
}
