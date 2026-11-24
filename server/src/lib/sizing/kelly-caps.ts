/**
 * D-177 (Stage 2 gate finding F5-1) — the two Kelly caps are risk limits.
 * Sizing reads them from the risk policy once a policy version sets them
 * (version 3 on). Sizing settings version 1, from before, holds them so
 * that sizing as of an earlier time reproduces; a settings version that
 * starts while the policy sets a cap may not define it. Pure.
 */

import type { Limits } from "../risk/policy.ts";

export const KELLY_CAP_KEYS = ["totalKellyBudget", "maxKellyStake"] as const;
export type KellyCapKey = (typeof KELLY_CAP_KEYS)[number];
/** The Kelly caps a sizing settings version's own file entry holds. */
export type OwnCaps = Partial<Record<KellyCapKey, number>>;
type PolicyLimits = Pick<Limits, KellyCapKey> & { policyVersion: number };

/**
 * @param version the sizing settings version number
 * @param settings that version's own file entry
 * @param l the policy limits in force at the version's start
 * @returns the caps the entry holds
 * @throws when the entry defines a cap the policy sets: it is defined only in the policy
 */
export function ownCapsOf(version: number, settings: object, l: PolicyLimits): OwnCaps {
  const s = settings as OwnCaps;
  const twice = KELLY_CAP_KEYS.filter((k) => k in s && l[k] !== null);
  if (twice.length > 0)
    throw new Error(
      `sizing settings version ${String(version)} and risk policy version ${String(l.policyVersion)} both define ${twice.join(", ")}: since D-177 it is defined only in docs/risk/policy.json`,
    );
  return Object.fromEntries(KELLY_CAP_KEYS.filter((k) => k in s).map((k) => [k, s[k]]));
}

/**
 * @param l the policy limits in force
 * @param own the caps the settings version in force holds
 * @param version that settings version's number
 * @returns each cap: the policy's, or where the policy sets none, the version's own
 * @throws when neither sets a cap: sizing has no ceiling to use, so it does not size
 */
export function kellyCaps(
  l: PolicyLimits,
  own: OwnCaps,
  version: number,
): Record<KellyCapKey, number> {
  const out = {} as Record<KellyCapKey, number>;
  for (const k of KELLY_CAP_KEYS) {
    const v = l[k] ?? own[k];
    if (v === undefined)
      throw new Error(
        `${k} is set neither in risk policy version ${String(l.policyVersion)} nor in sizing settings version ${String(version)}`,
      );
    out[k] = v;
  }
  return out;
}
