/**
 * Task 018 — the owner's risk settings, as versioned data
 * (`docs/sizing/risk-settings.json`). A version is never edited in place:
 * a change is a new version with a later valid-from, and sizing at as_of
 * uses the version in force then, so a slate sized mid-change is
 * reproducible. Nothing here is a default in code.
 */

import { readFileSync } from "node:fs";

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
}

export interface SettingsVersion {
  version: number;
  validFrom: number;
  setBy: string;
  reason: string;
  settings: RiskSettings;
}

export const SETTINGS_URL = new URL("../../../../docs/sizing/risk-settings.json", import.meta.url);

/**
 * @param url where the settings data is (injectable for tests)
 * @returns every version, oldest first, and the paper capital
 */
export function readSettings(url: URL = SETTINGS_URL): {
  versions: SettingsVersion[];
  paperCapitalUsd: number;
} {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    paper: { capitalUsd: number };
    versions: (Omit<SettingsVersion, "validFrom"> & { validFrom: string })[];
  };
  return {
    paperCapitalUsd: doc.paper.capitalUsd,
    versions: doc.versions
      .map((v) => ({ ...v, validFrom: Date.parse(v.validFrom) }))
      .sort((a, b) => a.validFrom - b.validFrom),
  };
}

/**
 * @param versions every settings version
 * @param asOf unix ms
 * @returns the version in force at as_of, or null before the first
 */
export function settingsAt(
  versions: readonly SettingsVersion[],
  asOf: number,
): SettingsVersion | null {
  return (
    [...versions]
      .filter((v) => v.validFrom <= asOf)
      .sort((a, b) => b.validFrom - a.validFrom || b.version - a.version)
      .at(0) ?? null
  );
}
