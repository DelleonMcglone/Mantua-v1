/**
 * PORT-03 — the committed inputs the optimizer runs under: the risk
 * policy's limits (docs/risk/policy.json, through `risk/policy.ts`), the
 * sizing settings (through `sizing/settings.ts`, whose limits are the
 * policy's) and the Task 011 eligibility list (through `ev/signal.ts`).
 * Read-only: nothing here writes or loosens any of them.
 */

import { readEligibility, type Eligibility } from "../ev/signal.ts";
import { limitsAt, type Limits } from "../risk/policy.ts";
import { readSettings, settingsAt, type RiskSettings } from "../sizing/settings.ts";

/**
 * @param asOf unix ms
 * @returns the limits, settings and eligibility list in force
 * @throws when no sizing settings version is in force at as_of
 */
export function committedContext(asOf: number): {
  limits: Limits & { policyVersion: number };
  settings: RiskSettings;
  eligibility: Eligibility;
} {
  const v = settingsAt(readSettings().versions, asOf);
  if (!v) throw new Error("no sizing settings version is in force at as_of");
  return { limits: limitsAt(asOf), settings: v.settings, eligibility: readEligibility() };
}
