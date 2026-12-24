/**
 * PORT-03 — the constrained allocation optimizer. Advisory only.
 *
 * This is the one entry point. A caller names an account type and
 * contracts, and may set the seed and the longest lock-up; a request that
 * carries anything else, names a contract twice or names more than 50 is
 * refused (`request.ts`). Everything the answer
 * rests on is read here, as of the server's clock:
 *   - the risk policy's limits in force (`risk/policy.ts`, from
 *     docs/risk/policy.json), including the bad-week percentile, the
 *     sizing settings (`sizing/settings.ts`) and the Task 011 eligibility
 *     list (`ev/signal.ts`), through `context.ts`;
 *   - the account type's risk state (`risk-state-read.ts`): its active
 *     responses are applied to the settings, and "unknown" is a refusal;
 *   - the holdings and capital, from the ledger, and each contract's
 *     game, payout rule, limits, liquidity and costs (`portfolio-read.ts`);
 *   - the events, with their kickoff and market probabilities, and the
 *     approved signal's stored forecast (`forecast-read.ts`);
 *   - the stored correlation model (`models-read.ts`).
 *
 * It never makes an expected return. A candidate is sized only when
 * `eligibleProbability` returns an approved signal's stored forecast for
 * its event: the list must approve exactly one signal for the decision
 * time, which is derived from as_of and the stored kickoff. The market
 * consensus is the baseline, not a signal: under D-163 no signal is
 * approved, so the result today is no action, with the reason. No served
 * forecast is stored with its spread either (`forecast-read.ts`), so an
 * approval alone would not size anything.
 *
 * The method, the screens and the refusals are described in
 * `optimizer-internal.ts`, which holds the engine. Nothing there is part
 * of this surface: its injectable forms run only on objects the test kit
 * registered. That is a static control: a test scans the imports of
 * server/src, and of nothing else, so it is no runtime barrier against a
 * deliberate deep import and says nothing of code outside that folder.
 * The reads are not one database snapshot (`request.ts`). Read-only; no
 * order is placed or prepared.
 */

import type { DB } from "../../db/client.ts";
import { allocateFrom, refusedAdvice, type AllocationAdvice } from "./optimizer-internal.ts";
import { readRequest, type PortfolioRequest } from "./request.ts";
import { cmp } from "./types.ts";

export { METHOD, NO_SIGNAL_REASON } from "./optimizer-internal.ts";
export { summaryOf } from "./scenario-risk.ts";
export type { RiskSummary } from "./scenario-risk.ts";
export type { AdviceLine, AllocationAdvice } from "./optimizer-internal.ts";
export type { ContractRef } from "./portfolio-read.ts";
export type { PortfolioRequest } from "./request.ts";

/**
 * @param db the Drizzle client
 * @param req the account type and the contracts to consider
 * @returns advisory allocations, no action with the reason, or a refusal with the reason
 */
export async function optimizeAllocation(db: DB, req: PortfolioRequest): Promise<AllocationAdvice> {
  const asOf = Date.now();
  const r = await readRequest(db, req, asOf);
  if (!r.ok)
    return refusedAdvice({ asOf, accountType: r.accountType }, [`nothing is sized: ${r.reason}`]);
  const { request, context, unavailable } = r.value;
  const a = await allocateFrom(request, context);
  if (unavailable.length === 0) return a;
  return {
    ...a,
    reasons:
      a.status === "no_action" && request.candidates.length === 0
        ? ["no candidate could be read from stored data: see each one's reason"]
        : a.reasons,
    leftOut: [...a.leftOut, ...unavailable].sort((x, y) => cmp(x.candidateId, y.candidateId)),
  };
}
