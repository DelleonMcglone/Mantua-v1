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
 * the account type's drawdown and loss-limit state, read from stored data
 * by `risk-state-read.ts` `riskStateAt`. The state says which of three it
 * is: "none active", "active" with the responses, or "unknown" with the
 * reason. "Unknown" gives no context, so nothing is sized, and a bare list
 * is not a state: an empty one could mean either of the first or the last.
 * A response can only reduce the Kelly fraction or stop new stakes, never
 * loosen anything. `request.ts` is the only caller outside the tests, and
 * passes only what it read (checked by a static import scan of server/src,
 * which sees nothing outside that folder and is no runtime barrier).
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

/** The account type's risk state at a time. `drawdownPct` is how far below the peak it is, a share (0 at the peak). */
export type RiskState =
  | { state: "none active"; asOf: number; drawdownPct: number }
  | { state: "active"; asOf: number; drawdownPct: number; responses: readonly ActiveResponse[] }
  | { state: "unknown"; asOf: number; reason: string };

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

/** What went wrong in a read, without the query text Drizzle puts around it. */
export function readError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  return e.cause === undefined ? e.message : readError(e.cause);
}

const RESPONSES: readonly string[] = ["reduce_kelly", "require_investigate", "stop_actionable"];

/**
 * Why a list of active responses cannot be used, or null.
 * @param rs the responses in force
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
 * The responses a risk state holds.
 * @param risk the state read for as_of
 * @param asOf unix ms
 * @throws when the state is unknown, is not a state, or was read for another time
 */
export function responsesOf(risk: RiskState, asOf: number): readonly ActiveResponse[] {
  const r = risk as
    | Partial<Record<"state" | "asOf" | "reason" | "responses", unknown>>
    | null
    | undefined;
  if (r?.state === "unknown")
    throw new Error(`the account's risk state is unknown: ${String(r.reason)}`);
  if (r?.state !== "none active" && r?.state !== "active")
    throw new Error(
      "the account's risk state was not given, so its active responses are not known",
    );
  if (r.asOf !== asOf) throw new Error("the account's risk state was read for another time");
  if (r.state === "none active") {
    if (r.responses !== undefined)
      throw new Error("a risk state with no active response carries responses");
    return [];
  }
  const why = responsesProblem(r.responses);
  if (why !== null) throw new Error(why);
  const rs = r.responses as readonly ActiveResponse[];
  if (rs.length === 0) throw new Error("the risk state says responses are active and names none");
  return rs;
}

/**
 * @param asOf unix ms
 * @param risk the account type's risk state at as_of (`riskStateAt`)
 * @returns the limits, the settings with the active responses applied, and the eligibility list in force
 * @throws when as_of is not a time, the risk state is unknown or malformed, or no sizing settings version is in force at as_of
 */
export function committedContext(asOf: number, risk: RiskState): Context {
  if (!Number.isSafeInteger(asOf)) throw new Error("as_of is not a time in whole milliseconds");
  const responses = responsesOf(risk, asOf);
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
