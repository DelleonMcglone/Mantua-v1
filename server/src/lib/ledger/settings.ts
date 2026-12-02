/**
 * Task 022 — the owner's portfolio settings as versioned data
 * (`docs/portfolio/settings.json`): which stablecoins the owner counts as
 * equal to a dollar (none by default) and the reconciliation tolerances.
 * A change is a new version; the version in force at a time is used.
 */

import { readFileSync } from "node:fs";

export interface PortfolioSettings {
  version: number;
  validFrom: number;
  /** Stablecoins the owner has chosen to count as one US dollar. */
  treatAsUsd: string[];
  /** The largest derived-against-reported difference that is not an issue. */
  tolerances: { cash: number; quantity: number };
  /** How lots are matched to closes for P&L (Task 023). A version without it uses FIFO. */
  lotMethod?: "fifo" | "average";
}
export const SETTINGS_URL = new URL("../../../../docs/portfolio/settings.json", import.meta.url);

/** @param url where the settings data is (injectable for tests) */
export function readPortfolioSettings(url: URL = SETTINGS_URL): PortfolioSettings[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Omit<PortfolioSettings, "validFrom"> & { validFrom: string })[];
  };
  return doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(v.validFrom) }))
    .sort((a, b) => a.validFrom - b.validFrom);
}

/**
 * @param versions every settings version
 * @param t unix ms
 * @returns the version in force at t; the first version before any is in force
 */
export function portfolioSettingsAt(
  versions: readonly PortfolioSettings[],
  t: number,
): PortfolioSettings | null {
  return [...versions].filter((v) => v.validFrom <= t).at(-1) ?? versions.at(0) ?? null;
}

/**
 * The lot method in force when figures are produced (Task 023): it applies
 * to all history. FIFO when no version sets one.
 * @param now unix ms
 */
export const lotMethodAt = (now: number): "fifo" | "average" =>
  portfolioSettingsAt(readPortfolioSettings(), now)?.lotMethod ?? "fifo";
