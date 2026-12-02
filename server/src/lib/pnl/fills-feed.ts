/**
 * Task 023 — actual against predicted execution costs, fed into Task
 * 016's real-fill comparison. For each buy linked to a Task 020 call:
 * the costs Task 016 estimates at the call's own decision time, against
 * what the fill paid (its price over the decision-time mid, and the
 * ledger's fees for it). A fill with no linked call, or no estimate
 * available at that time, is listed as skipped with the reason: a
 * position opened outside Mantua has no decision to compare with.
 * Read-only.
 */

import type { DB } from "../../db/client.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { compareFill, fillBias } from "../costs/fills.ts";
import type { AccountType } from "../ledger/types.ts";
import { micro, num, sum } from "./dec.ts";
import { accountInputs, lotMethodAt } from "./inputs-read.ts";
import { effective } from "./lots.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @returns each comparison, Task 016's bias over them (with its alert), and the fills skipped
 */
export async function fillComparisons(
  db: DB,
  type: AccountType,
  asOf: number,
  now: number = Date.now(),
) {
  const i = await accountInputs(db, type, asOf, lotMethodAt(now));
  const comparisons: ReturnType<typeof compareFill>[] = [];
  const skipped: { eventId: number; reason: string }[] = [];
  for (const a of i.inputs) {
    const live = effective(a.events, asOf);
    const buys = live.filter((e) => e.type === "fill" && e.side === "buy");
    for (const e of buys) {
      const call = e.links?.callId === undefined ? undefined : i.calls.get(e.links.callId);
      if (!call || call.mid === null || e.contractId === null || !e.quantity || e.price === null) {
        skipped.push({ eventId: e.id, reason: "no linked call with a decision-time mid" });
        continue;
      }
      const predicted = await estimateCostsAt(db, e.contractId, "yes", e.quantity, call.asOf);
      if (!predicted.available) {
        skipped.push({
          eventId: e.id,
          reason: `no estimate at the decision time: ${predicted.reason}`,
        });
        continue;
      }
      const next = buys.find((b) => b.contractId === e.contractId && b.venueTime > e.venueTime);
      const fees = live.filter(
        (f) =>
          f.type === "fee" &&
          f.side === "buy" &&
          f.contractId === e.contractId &&
          f.venueTime >= e.venueTime &&
          (!next || f.venueTime < next.venueTime),
      );
      comparisons.push(
        compareFill(predicted, {
          contracts: e.quantity,
          averagePrice: e.price,
          feesUsd: num(-sum(fees.map((f) => micro(f.amount)))),
          otherUsd: 0,
          decisionMid: call.mid,
        }),
      );
    }
  }
  return { accountType: type, comparisons, bias: fillBias(comparisons), skipped };
}
