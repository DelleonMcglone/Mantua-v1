/**
 * Task 024 — the owner's exposure settings as versioned data
 * (`docs/exposure/settings.json`): when a limit warns, the optional
 * weekly risk budget, the bad-week percentile, the concentration
 * thresholds and the correlation fit's settings. The limits themselves
 * are Task 018's. A change is a new version; nothing here changes one.
 */

import { readFileSync } from "node:fs";

export interface ExposureSettings {
  version: number;
  validFrom: number;
  /** A limit warns when this share of it is used. */
  warnLevel: number;
  /** The share of capital that may be lost in a bad week; null when no budget is set. */
  weeklyRiskBudgetPct: number | null;
  /** The percentile that defines a bad week (0.05: the worst week in twenty). */
  badWeekPercentile: number;
  /** The largest share of capital in open positions that may rest on one of each; null is no alert. */
  concentration: {
    factor: number | null;
    signal: number | null;
    team: number | null;
    venue: number | null;
  };
  correlation: { minPairs: number; shrinkGrid: number[]; refit: string };
}
export const EXPOSURE_SETTINGS_URL = new URL(
  "../../../../docs/exposure/settings.json",
  import.meta.url,
);

/** @param url where the settings data is (injectable for tests) */
export function readExposureSettings(url: URL = EXPOSURE_SETTINGS_URL): ExposureSettings[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Omit<ExposureSettings, "validFrom"> & { validFrom: string })[];
  };
  return doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(v.validFrom) }))
    .sort((a, b) => a.validFrom - b.validFrom);
}

/** The version in force at a time; the first version before any is in force. */
export function exposureSettingsAt(
  versions: readonly ExposureSettings[],
  t: number,
): ExposureSettings {
  const v = [...versions].filter((x) => x.validFrom <= t).at(-1) ?? versions.at(0);
  if (!v) throw new Error("no exposure settings");
  return v;
}
