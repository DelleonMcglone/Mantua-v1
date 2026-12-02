/**
 * Task 020 — recording a slate's calls and re-evaluating waits. One run:
 *
 *  1. Every wait whose trigger has come is re-assessed at now and the new
 *     call recorded as a `reassessment` linked to the wait. If kickoff has
 *     come first, an `expiry` row is recorded and nothing is assessed. The
 *     trigger is a time; awaited data that appears earlier is picked up by
 *     step 2, which records the changed call as a `reassessment` too.
 *  2. Every contract on the week's slate is assessed and its call recorded
 *     when it differs from the latest one recorded for it.
 *
 * Calls are recorded only before kickoff. Nothing here places an order.
 */

import { riskResponsesAt } from "../risk/responses-read.ts";
import type { DB } from "../../db/client.ts";
import { assessSlate, assessTrade } from "./assess-read.ts";
import type { History } from "./facts-read.ts";
import { dueWaits, recordCall, recordIfChanged } from "./record.ts";

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @param opts the venue's liquidity history (Task 017), for the liquidity wait
 * @returns what was recorded
 */
export async function runCalls(db: DB, now: number, given: { history?: History } = {}) {
  // Task 026: the paper portfolio's risk policy responses, read once for the run
  const opts = { ...given, responses: await riskResponsesAt(db, "paper", now) };
  const resolved: { contractId: string; from: number; to: string }[] = [];
  for (const w of await dueWaits(db, now)) {
    const a = w.assessment;
    if (now >= a.kickoffMs) {
      await recordCall(db, a, w.facts, "expiry", w.id);
      resolved.push({ contractId: a.contractId, from: w.id, to: "expired at kickoff" });
      continue;
    }
    const again = await assessTrade(db, a.contractId, a.side, now, opts);
    if (!again) continue;
    await recordCall(db, again.assessment, again.facts, "reassessment", w.id);
    resolved.push({ contractId: a.contractId, from: w.id, to: again.assessment.call });
  }
  const slate = await assessSlate(db, now, opts);
  let recorded = 0;
  for (const x of slate.all) {
    if (x.assessment.asOf >= x.assessment.kickoffMs) continue;
    if ((await recordIfChanged(db, x.assessment, x.facts)) !== null) recorded += 1;
  }
  const count = (c: string) => slate.all.filter((x) => x.assessment.call === c).length;
  return {
    at: now,
    assessed: slate.all.length,
    recorded,
    waitsResolved: resolved,
    calls: {
      Actionable: count("Actionable"),
      Investigate: count("Investigate"),
      Wait: count("Wait"),
      Pass: count("Pass"),
    },
    slate,
  };
}
