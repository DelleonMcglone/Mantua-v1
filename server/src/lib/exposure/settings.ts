/**
 * Task 024 — exposure's settings. The correlation fit's settings are
 * versioned data (`docs/exposure/settings.json`); the warning level, the
 * weekly risk budget, the bad-week percentile and the concentration
 * thresholds come from the one risk policy (Task 026,
 * `docs/risk/policy.json`) in force at the time. Nothing here changes
 * either.
 */

import { readFileSync } from "node:fs";
import { limitsAt, readPolicy, type Limits, type Policy } from "../risk/policy.ts";

export interface ExposureSettings {
  version: number;
  validFrom: number;
  /** A limit warns when this share of it is used (risk policy). */
  warnLevel: number;
  /** The share of capital that may be lost in a bad week; null when no budget is set (risk policy). */
  weeklyRiskBudgetPct: number | null;
  /** The percentile that defines a bad week (risk policy). */
  badWeekPercentile: number;
  /** The largest share of capital in open positions that may rest on one of each; null is no alert (risk policy). */
  concentration: {
    factor: number | null;
    signal: number | null;
    team: number | null;
    venue: number | null;
  };
  correlation: { minPairs: number; shrinkGrid: number[]; refit: string };
  /** Set on versions read from the settings file: the policy fields come from the risk policy at the time. */
  fromPolicy?: boolean;
  policyVersion?: number;
}
export const EXPOSURE_SETTINGS_URL = new URL(
  "../../../../docs/exposure/settings.json",
  import.meta.url,
);
const POLICY_FIELDS = [
  "warnLevel",
  "weeklyRiskBudgetPct",
  "badWeekPercentile",
  "concentration",
] as const;
const fill = <T extends object>(v: T, l: Limits & { policyVersion: number }) => ({
  ...v,
  warnLevel: l.warnLevel,
  weeklyRiskBudgetPct: l.weeklyRiskBudgetPct,
  badWeekPercentile: l.badWeekPercentile,
  concentration: l.concentration,
  policyVersion: l.policyVersion,
});

/**
 * @param url where the settings data is (injectable for tests)
 * @param policy the risk policy the limits come from
 * @throws when the settings file defines a policy field: those live only in the risk policy
 */
export function readExposureSettings(
  url: URL = EXPOSURE_SETTINGS_URL,
  policy: Policy = readPolicy(),
): ExposureSettings[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Pick<ExposureSettings, "version" | "correlation"> & { validFrom: string })[];
  };
  const dup = doc.versions.flatMap((v) => POLICY_FIELDS.filter((k) => k in v));
  if (dup.length > 0)
    throw new Error(
      `the exposure settings define ${[...new Set(dup)].join(", ")}: limits are defined only in docs/risk/policy.json`,
    );
  return doc.versions
    .map((v) => {
      const validFrom = Date.parse(v.validFrom);
      return { ...fill({ ...v, validFrom }, limitsAt(validFrom, policy)), fromPolicy: true };
    })
    .sort((a, b) => a.validFrom - b.validFrom);
}

/** The version in force at a time (the first before any), with the risk policy's fields in force then. */
export function exposureSettingsAt(
  versions: readonly ExposureSettings[],
  t: number,
  policy?: Policy,
): ExposureSettings {
  const v = [...versions].filter((x) => x.validFrom <= t).at(-1) ?? versions.at(0);
  if (!v) throw new Error("no exposure settings");
  return v.fromPolicy ? fill(v, limitsAt(t, policy ?? readPolicy())) : v;
}
