/**
 * Task 020 — the call rules as versioned settings
 * (`docs/trade-quality/call-rules.json`). A change of rule or threshold is
 * a new version with a later valid-from, approved by the owner; nothing
 * here changes a rule automatically. An assessment at as_of uses the
 * version in force then and records its number.
 */

import { readFileSync } from "node:fs";
import type { ItemId } from "./types.ts";

export interface Thresholds {
  /** A gap between Mantua's payout probability and the venue's mid beyond this needs a human look. */
  maxGapToMarket: number;
  /** Waiting for liquidity is worth it when depth is usually at least this many times deeper later. */
  betterLiquidityLaterRatio: number;
  /** Task 009 categories that need a human look. */
  investigateDisagreements: string[];
  /** Checklist items whose warning does not stop an Actionable call. */
  nonBlockingWarnings: ItemId[];
}
export interface RulesVersion {
  version: number;
  validFrom: number;
  setBy: string;
  reason: string;
  thresholds: Thresholds;
}

export const RULES_URL = new URL("../../../../docs/trade-quality/call-rules.json", import.meta.url);

/** @param url where the rules data is (injectable for tests) */
export function readRules(url: URL = RULES_URL): RulesVersion[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Omit<RulesVersion, "validFrom"> & { validFrom: string })[];
  };
  return doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(v.validFrom) }))
    .sort((a, b) => a.validFrom - b.validFrom);
}

/**
 * @param versions every rules version
 * @param asOf unix ms
 * @returns the version in force at as_of, or null before the first
 */
export function rulesAt(versions: readonly RulesVersion[], asOf: number): RulesVersion | null {
  return (
    [...versions]
      .filter((v) => v.validFrom <= asOf)
      .sort((a, b) => b.validFrom - a.validFrom || b.version - a.version)
      .at(0) ?? null
  );
}
