/**
 * PORT-03 — the constrained allocation optimizer. Advisory only.
 *
 * This is the one entry point. It reads what it runs under itself and
 * takes none of it from the caller:
 *   - the risk policy's limits in force (`risk/policy.ts`, from
 *     docs/risk/policy.json), including the bad-week percentile;
 *   - the sizing settings in force (`sizing/settings.ts`), with the
 *     policy's active responses applied (`risk/responses.ts`);
 *   - the Task 011 eligibility list (`ev/signal.ts`, kept only when it
 *     passes `parseEligibility`).
 * All three through `context.ts`. A request carries no limits, no
 * settings, no eligibility list and no percentile; a candidate carries no
 * signal name, version, decision time, segment or probability. If a
 * caller puts any of them on the request they are not read.
 *
 * It never makes an expected return. A candidate is sized only when
 * `eligibleProbability` returns an approved signal's stored forecast for
 * its event: the list must approve exactly one signal for the decision
 * time, and the decision time is derived from as_of and the kickoff on
 * the event. The market consensus is the baseline, not a signal: under
 * D-163 no signal is approved, so the result today is no action, with the
 * reason.
 *
 * What a caller does supply: the portfolio and capital, the events (each
 * with its kickoff), the candidates' contract facts and costs, a loader
 * for the approved signal's stored forecast, the simulation seed, and the
 * policy's active responses for the account (`risk/responses-read.ts`
 * `riskResponsesAt`), which are required and can only tighten.
 *
 * TRUST BOUNDARIES, each to be closed before any signal is approved or
 * this module is wired to anything. For sizing they do not matter while
 * the list approves nothing, because no return exists to size; they would
 * the day one is approved. That holds for sizing only: the correlation
 * models a caller supplies already change the risk figures `analyzeChange`
 * and `jointRisk` report today, approved signal or not:
 *   - the loader, as_of, each event's kickoff and each candidate's costs
 *     are the caller's. The checks on the loader's output confirm it is
 *     labelled as the approved signal's forecast for that decision time;
 *     they cannot confirm it is the stored forecast, that as_of is now,
 *     that the kickoff is the canonical one, or that the costs are the
 *     costs module's for that book. Closing this needs readers of stored
 *     forecasts, events and books here.
 *   - the correlation models are the caller's. A pair a supplied model
 *     calls supported is simulated at that model's estimate in both runs,
 *     so a made-up model with a low estimate skips the conservative
 *     fallback floor. Closing this needs the committed models read here.
 *   - the active responses are the caller's, and an empty list cannot be
 *     told apart from responses that were never read (`context.ts`).
 *
 * The method, the screens and the refusals are described in
 * `optimizer-internal.ts`, which holds the engine. Nothing there is part
 * of this surface: its injectable forms run only on objects the test kit
 * registered (a static control on the import graph, checked by a test;
 * not a runtime barrier against a deliberate deep import). Pure apart
 * from reading the three committed files and calling the loader; no order
 * is placed or prepared.
 */

import { committedContext } from "./context.ts";
import {
  allocateFrom,
  refusedAdvice,
  type AllocationAdvice,
  type AllocationRequest,
} from "./optimizer-internal.ts";

export { METHOD, NO_SIGNAL_REASON } from "./optimizer-internal.ts";
export { summaryOf } from "./scenario-risk.ts";
export type { RiskSummary } from "./scenario-risk.ts";
export type {
  AdviceLine,
  AllocationAdvice,
  AllocationRequest,
  CandidateRequest,
  SignalLoader,
} from "./optimizer-internal.ts";

/**
 * @param req the portfolio, the events, the candidates and the active responses
 * @returns advisory allocations, no action with the reason, or a refusal with the reason
 */
export async function optimizeAllocation(req: AllocationRequest): Promise<AllocationAdvice> {
  let ctx;
  try {
    ctx = committedContext(req.asOf, req.responses);
  } catch (e) {
    return refusedAdvice({ asOf: req.asOf, accountType: req.accountType }, [
      `the committed policy, settings and responses could not be read, so nothing is sized: ${e instanceof Error ? e.message : String(e)}`,
    ]);
  }
  return allocateFrom(req, ctx);
}
