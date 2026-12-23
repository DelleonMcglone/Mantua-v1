/**
 * PORT-03 — the committed inputs the optimizer runs under: the risk
 * policy's limits (docs/risk/policy.json, through `risk/policy.ts`), the
 * sizing settings (through `sizing/settings.ts`, whose limits are the
 * policy's) with the policy's active responses applied
 * (`risk/responses.ts` `sizingWith`, as `sizing/size-read.ts` and
 * `trade-quality/assess-read.ts` apply them), and the Task 011
 * eligibility list (through `ev/signal.ts`, which keeps a list only when
 * it passes `parseEligibility`).
 *
 * The responses are the one input that is not a committed file: they are
 * the account's drawdown and loss-limit state (`risk/status.ts`), read
 * for the account type at as_of by `risk/responses-read.ts`
 * `riskResponsesAt`. They are required. A response can only reduce the
 * Kelly fraction or stop new stakes, never loosen anything.
 *
 * TRUST BOUNDARY, to be closed before any signal is approved or this
 * module is wired to anything: the responses are the caller's word. An
 * empty list cannot be told apart from "the caller did not read them", so
 * a caller that passes `[]` for an account in drawdown runs with no
 * drawdown response and no loss-limit stop. Closing it needs a stored-data
 * reader here (the account's risk status at as_of), which this module
 * does not have.
 *
 * Read-only: nothing here writes or loosens any of them, and nothing
 * reads the environment. The context is frozen and marked as the
 * committed one (`isCommitted`). Any other context runs only when the
 * test kit registered it (`registerForTestKit`, see below).
 */

import { readEligibility, type Eligibility } from "../ev/signal.ts";
import { limitsAt, type Limits } from "../risk/policy.ts";
import { sizingWith, type ActiveResponse } from "../risk/responses.ts";
import { readSettings, settingsAt, type RiskSettings } from "../sizing/settings.ts";

export interface Context {
  limits: Limits & { policyVersion: number };
  /** The settings in force with the active responses applied. */
  settings: RiskSettings;
  eligibility: Eligibility;
}

const COMMITTED = new WeakSet<object>();
/** Whether a context is one `committedContext` built (and froze), not one put together by hand. */
export const isCommitted = (c: object): boolean => COMMITTED.has(c);

/**
 * The objects the test kit (`intel-fake.ts`) has registered: hand-made
 * contexts and inputs that carry their own limits, settings or eligibility
 * list. The injectable forms in this directory run only on a registered
 * object, and the only caller of `registerForTestKit` is the test kit.
 *
 * This is a static, reviewable control, not a runtime barrier. Nothing
 * here reads the environment. A test (`review-fixes.test.ts`) fails when
 * any file under server/src other than a test or the kit imports the kit
 * or the engine file, or names this function, so the control is the
 * import graph a reviewer can read. It does not stop code that
 * deliberately imports this function and registers its own object: that
 * would be a visible change the scan test rejects.
 */
const TEST_KIT = new WeakSet<object>();
/** TEST KIT ONLY. Marks a hand-made context or input as the test kit's. The kit (`intel-fake.ts`) is its only caller. */
export function registerForTestKit<T extends object>(o: T): T {
  TEST_KIT.add(o);
  return o;
}
/** Whether the test kit registered this object. */
export const isTestKitObject = (o: object): boolean => TEST_KIT.has(o);

const RESPONSES: readonly string[] = ["reduce_kelly", "require_investigate", "stop_actionable"];

/**
 * Why a list of active responses cannot be used, or null.
 * @param rs what the caller passed as the responses in force
 */
export function responsesProblem(rs: unknown): string | null {
  if (!Array.isArray(rs))
    return "the risk policy's active responses were not given: without them the drawdown responses and loss-limit stops cannot be applied";
  for (const r of rs as unknown[]) {
    if (r === null || typeof r !== "object") return "an active response is not an object";
    const x = r as Record<string, unknown>;
    if (typeof x["response"] !== "string" || !RESPONSES.includes(x["response"]))
      return `an active response names an unknown response (${String(x["response"])})`;
    if (typeof x["because"] !== "string") return "an active response does not say why it is on";
    const m = x["kellyMultiplier"];
    if (m !== undefined && !(typeof m === "number" && Number.isFinite(m) && m >= 0 && m <= 1))
      return "an active response's Kelly multiplier is not a number between 0 and 1";
    // `sizingWith` reads a missing multiplier as 1: a reduction that reduces nothing is refused, not applied
    if (x["response"] === "reduce_kelly" && m === undefined)
      return "an active response reduces the Kelly fraction but gives no multiplier, so it would reduce nothing";
  }
  return null;
}

/**
 * @param asOf unix ms
 * @param responses the risk policy's responses in force for the account (`riskResponsesAt`); an empty list when none is on
 * @returns the limits, the settings with the responses applied, and the eligibility list in force
 * @throws when as_of is not a time, the responses are missing or malformed, or no sizing settings version is in force at as_of
 */
export function committedContext(asOf: number, responses: readonly ActiveResponse[]): Context {
  if (!Number.isSafeInteger(asOf)) throw new Error("as_of is not a time in whole milliseconds");
  const why = responsesProblem(responses);
  if (why !== null) throw new Error(why);
  const v = settingsAt(readSettings().versions, asOf);
  if (!v) throw new Error("no sizing settings version is in force at as_of");
  const limits = limitsAt(asOf);
  const ctx: Context = Object.freeze({
    limits: Object.freeze({
      ...limits,
      concentration: Object.freeze({ ...limits.concentration }),
      drawdownResponses: Object.freeze(
        limits.drawdownResponses.map((r) => Object.freeze({ ...r })),
      ) as Limits["drawdownResponses"],
    }),
    settings: Object.freeze({ ...sizingWith(v, responses).settings }),
    eligibility: Object.freeze(
      readEligibility().map((e) =>
        Object.freeze({ ...e, segments: Object.freeze([...e.segments]) as string[] }),
      ),
    ),
  });
  COMMITTED.add(ctx);
  return ctx;
}
