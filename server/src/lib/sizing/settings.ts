/**
 * Task 018 — the owner's risk settings, as versioned data
 * (`docs/sizing/risk-settings.json`). A version is never edited in place:
 * a change is a new version with a later valid-from, and sizing at as_of
 * uses the version in force then, so a slate sized mid-change is
 * reproducible. Nothing here is a default in code. The limits, and since
 * D-177 the two Kelly caps, come from the risk policy in force at as_of.
 */

import { readFileSync } from "node:fs";
import { limitsAt, readPolicy, type Policy } from "../risk/policy.ts";
import { kellyCaps, ownCapsOf, type KellyCapKey, type OwnCaps } from "./kelly-caps.ts";

export { KELLY_CAP_KEYS } from "./kelly-caps.ts";

export interface RiskSettings {
  /** `no_trades`: every size is zero (the backtest's verdict for the current signal set). */
  mode: "sized" | "no_trades";
  /** The share of the Kelly stake actually taken. */
  kellyFraction: number;
  /** The percentile of the payout probability Kelly is computed from (25: the 50% interval's low end). */
  conservativePercentile: 25 | 10;
  /** The most of capital all simultaneous new stakes on a slate may take together. */
  totalKellyBudget: number;
  maxPctPerPosition: number;
  maxPctPerGame: number;
  maxPctPerTeam: number;
  maxPctPerDay: number;
  maxPctPerWeek: number;
  maxPctNflExposure: number;
  /** Net EV per dollar staked below which nothing is traded. */
  minNetEvPerDollar: number;
  /** Whether a `thin` liquidity label may be sized at all. */
  allowThin: boolean;
  /** The full-Kelly stake is never taken above this share of capital (prices near 1¢ and 99¢ make it jumpy). */
  maxKellyStake: number;
  /** Task 026: a drawdown response in force that reduced the Kelly fraction, in words. */
  policyResponse?: string;
  /** Task 026: a policy response that stops new positions, in words. */
  policyStop?: string;
}

/** The limits sizing reads from the risk policy (Task 026); the settings file holds none of them. */
export const LIMIT_KEYS = [
  "maxPctPerPosition",
  "maxPctPerGame",
  "maxPctPerTeam",
  "maxPctPerDay",
  "maxPctPerWeek",
  "maxPctNflExposure",
] as const;
type LimitKey = (typeof LIMIT_KEYS)[number];

export interface SettingsVersion {
  /** Set on versions read from the settings file: their limits come from the risk policy at as_of. */
  fromPolicy?: boolean;
  /** The risk policy version the limits were taken from. */
  policyVersion?: number;
  /** The Kelly caps this version's own file entry holds (only versions from before the policy set them). */
  ownCaps?: OwnCaps;
  version: number;
  validFrom: number;
  setBy: string;
  reason: string;
  settings: RiskSettings;
}

export const SETTINGS_URL = new URL("../../../../docs/sizing/risk-settings.json", import.meta.url);

/** The policy's limits and Kelly caps in force (D-177: a cap the policy does not set is the version's own). */
const pick = (l: ReturnType<typeof limitsAt>, own: OwnCaps, version: number) => ({
  ...(Object.fromEntries(LIMIT_KEYS.map((k) => [k, l[k]])) as Pick<RiskSettings, LimitKey>),
  ...kellyCaps(l, own, version),
});

/**
 * @param url where the settings data is (injectable for tests)
 * @param policy the risk policy the limits come from
 * @returns every version, oldest first, each with the policy's limits at its start, and the paper capital
 * @throws when the settings file defines a limit, or a Kelly cap the policy sets at the version's start: limits live only in the risk policy
 */
export function readSettings(
  url: URL = SETTINGS_URL,
  policy: Policy = readPolicy(),
): {
  versions: SettingsVersion[];
  paperCapitalUsd: number;
} {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    paper: { capitalUsd: number };
    versions: (Omit<SettingsVersion, "validFrom" | "settings"> & {
      validFrom: string;
      settings: Omit<RiskSettings, LimitKey | KellyCapKey> & OwnCaps;
    })[];
  };
  const dup = doc.versions.flatMap((v) => LIMIT_KEYS.filter((k) => k in v.settings));
  if (dup.length > 0)
    throw new Error(
      `the sizing settings define ${[...new Set(dup)].join(", ")}: limits are defined only in docs/risk/policy.json`,
    );
  return {
    paperCapitalUsd: doc.paper.capitalUsd,
    versions: doc.versions
      .map((v) => {
        const validFrom = Date.parse(v.validFrom);
        const l = limitsAt(validFrom, policy);
        const ownCaps = ownCapsOf(v.version, v.settings, l);
        return {
          ...v,
          validFrom,
          fromPolicy: true,
          policyVersion: l.policyVersion,
          ownCaps,
          settings: { ...v.settings, ...pick(l, ownCaps, v.version) },
        };
      })
      .sort((a, b) => a.validFrom - b.validFrom),
  };
}

/**
 * @param versions every settings version
 * @param asOf unix ms
 * @param policy the risk policy (the committed one when omitted)
 * @returns the version in force at as_of, with the policy's limits in force then, or null before the first
 */
export function settingsAt(
  versions: readonly SettingsVersion[],
  asOf: number,
  policy?: Policy,
): SettingsVersion | null {
  const v =
    [...versions]
      .filter((x) => x.validFrom <= asOf)
      .sort((a, b) => b.validFrom - a.validFrom || b.version - a.version)
      .at(0) ?? null;
  if (!v?.fromPolicy) return v;
  const l = limitsAt(asOf, policy ?? readPolicy());
  return {
    ...v,
    policyVersion: l.policyVersion,
    settings: { ...v.settings, ...pick(l, v.ownCaps ?? {}, v.version) },
  };
}
