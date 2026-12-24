/**
 * Task 028 — `confirm_paper_order`: the explicit confirmation step, then
 * the paper order (Task 027). In order:
 *
 *   1. The confirmation must restate the preview's side, size, limit
 *      price, total cost and maximum loss exactly.
 *   2. The preview must not have been decided already, and must still be
 *      valid now (expiry, price tolerance, staleness, market open, rules
 *      and call unchanged); otherwise it must be refreshed.
 *   3. A breach (Tasks 024, 026) or another pre-trade reason (Task 027)
 *      blocks the order: recorded as blocked, with the reasons.
 *   4. A Pass needs the user's acknowledgement of the Pass and its
 *      reasons; it is recorded, and the order is marked against the call
 *      for Task 025's attribution.
 *   5. The decision is recorded as confirmed, and the paper order is
 *      placed carrying the preview's id, both or neither. There is no
 *      live order path.
 */

import type { DB } from "../../db/client.ts";
import { placeOrder } from "../paper-trading/place.ts";
import { micro } from "../pnl/dec.ts";
import { currentOf } from "./current-read.ts";
import { validity } from "./freeze.ts";
import { previewSettingsAt, readPreviewSettings } from "./settings.ts";
import { decisionsOf, getPreview, insertDecision } from "./store.ts";

export interface Confirmation {
  side: string;
  size: number;
  limitPrice: number | null;
  totalCostUsd: number | null;
  maxLossUsd: number | null;
  /** Required when Mantua's call is Pass. */
  acknowledgePass?: boolean;
}

export type ConfirmResult =
  | { status: "refused"; reasons: string[] }
  | { status: "invalid"; reasons: string[] }
  | { status: "blocked"; reasons: string[] }
  | { status: "placed" | "rejected"; orderId: string; reasons: string[] };

/**
 * @param db the Drizzle client
 * @param id the preview
 * @param c what the user confirmed
 * @param now unix ms
 */
export async function confirmPaperOrder(
  db: DB,
  id: string,
  c: Confirmation,
  now: number,
): Promise<ConfirmResult> {
  const s = await getPreview(db, id);
  if (!s) return { status: "refused", reasons: [`unknown trade preview ${id}`] };
  const p = s.preview;
  const done = (await decisionsOf(db, id)).at(0);
  if (done)
    return {
      status: "refused",
      reasons: [`the trade preview was already ${done.decision}: refresh it`],
    };
  const k = p.confirm;
  const restated =
    c.side === k.side &&
    c.size === k.size &&
    c.limitPrice === k.limitPrice &&
    c.totalCostUsd === k.totalCostUsd &&
    c.maxLossUsd === k.maxLossUsd;
  if (!restated)
    return {
      status: "refused",
      reasons: [
        "the confirmation does not restate the preview's side, size, limit price, total cost and maximum loss",
      ],
    };
  const tolerance = previewSettingsAt(readPreviewSettings(), p.createdAt).settings.priceTolerance;
  const v = validity(
    s.frozen,
    await currentOf(db, p.input.contractId, p.input.size, now, id),
    tolerance,
  );
  if (!v.valid) return { status: "invalid", reasons: [...v.reasons, "refresh the preview"] };
  const base = { previewId: id, at: now, size: p.input.size, limitPrice: p.input.limitPrice };
  if (p.blocked.length > 0) {
    await insertDecision(db, {
      ...base,
      decision: "blocked",
      acknowledgements: {},
      reason: p.blocked.join("; "),
    });
    return { status: "blocked", reasons: p.blocked };
  }
  if (p.needsPassAcknowledgement && c.acknowledgePass !== true)
    return {
      status: "refused",
      reasons: [
        "Mantua's call is Pass: acknowledge the Pass and its reasons to paper trade against it",
      ],
    };
  const against = p.call === "Pass";
  const reasons = p.sections.find((x) => x.id === "call")?.notes ?? [];
  // one transaction: a placement that fails leaves the preview undecided, to confirm again
  const order = await db.transaction(async (nested) => {
    const tx = nested as unknown as DB;
    await insertDecision(tx, {
      ...base,
      decision: "confirmed",
      acknowledgements: against ? { pass: true, call: p.call, reasons } : {},
      reason: against ? "confirmed against a Pass, acknowledged" : "confirmed",
    });
    return placeOrder(
      tx,
      {
        accountId: p.input.accountId,
        contractId: p.input.contractId,
        side: "buy",
        kind: p.input.kind,
        quantity: micro(p.input.size),
        limitPrice: p.input.limitPrice === null ? null : micro(p.input.limitPrice),
        tif: p.input.kind === "market" ? "IOC" : "GTC",
        expiresAt: null,
        links: {
          preview: { id, call: p.call, againstCall: against },
          ...(p.sourceIds.thesisId === null ? {} : { thesisId: p.sourceIds.thesisId }),
        },
        previewId: id,
      },
      now,
      "live_paper",
    );
  });
  return {
    status: order.state === "accepted" ? "placed" : "rejected",
    orderId: order.orderId,
    reasons: order.reasons,
  };
}
