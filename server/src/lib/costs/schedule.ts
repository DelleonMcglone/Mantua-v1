/**
 * Task 016 — venue fee schedules as versioned data. The reviewed versions
 * live in `docs/venues/fee-schedules/<venue>.json`, each with its sources,
 * retrieval time and valid-from date; versions the monitor detects from
 * the venue's own published parameters are stored in Postgres and merged
 * in. `scheduleAt` returns the version in force at as_of and never a later
 * one, so a backtest uses the fees of its own time.
 */

import { readFileSync } from "node:fs";

export interface FeeParams {
  /** The only documented formula: shares × rate × p × (1 − p). */
  formula: string;
  takerRate: number;
  exponent: number;
  takerOnly: boolean;
  makerRate: number;
  roundDecimals: number;
  minFeeUsd: number;
}

export interface OtherCost {
  name: string;
  scope: "per_trade" | "per_account";
  /** Null: not known. */
  usd: number | null;
  basis: string;
  source: string;
  note: string;
}

export interface FeeVersion {
  version: number;
  /** Unix ms from which the version is in force. */
  validFrom: number;
  retrievedAt: number;
  summary: string;
  sources: { url: string; says: string }[];
  feeTypes: Readonly<Partial<Record<string, FeeParams>>>;
  other: OtherCost[];
  assumptions: string[];
  /** `reviewed`: from the data file. `detected`: created by the monitor, awaiting review.
   *  `unverified`: from the data file, which says its rates were not read
   *  first-hand from the venue's own document (`"review": "unverified"`). */
  review: "reviewed" | "detected" | "unverified";
}

export const FORMULA = "shares_x_rate_x_p_x_1_minus_p";
const fileUrl = (venue: string): URL =>
  new URL(`../../../../docs/venues/fee-schedules/${venue}.json`, import.meta.url);

/**
 * The reviewed versions of a venue's schedule, oldest first.
 * @param venue the venue id
 * @param url where the data file is (injectable for tests)
 * @returns the versions; empty when the venue has no schedule file
 */
export function fileVersions(venue: string, url: URL = fileUrl(venue)): FeeVersion[] {
  let doc: { versions?: Record<string, unknown>[] };
  try {
    doc = JSON.parse(readFileSync(url, "utf8")) as typeof doc;
  } catch {
    return [];
  }
  return (doc.versions ?? []).map(fileVersion).sort((a, b) => a.validFrom - b.validFrom);
}

/**
 * One version of a data file as a FeeVersion. A file version is `reviewed`
 * unless the file itself says its rates were not confirmed first-hand.
 */
export function fileVersion(v: Record<string, unknown>): FeeVersion {
  return {
    ...v,
    validFrom: Date.parse(String(v["validFrom"])),
    retrievedAt: Date.parse(String(v["retrievedAt"])),
    review: v["review"] === "unverified" ? "unverified" : "reviewed",
  } as FeeVersion;
}

/**
 * The version in force at as_of.
 * @param versions every known version of one venue (any order)
 * @param asOf unix ms
 * @returns the latest version valid at or before as_of, or null before the first
 */
export function scheduleAt(versions: readonly FeeVersion[], asOf: number): FeeVersion | null {
  const ok = versions.filter((v) => v.validFrom <= asOf);
  return ok.sort((a, b) => b.validFrom - a.validFrom || b.version - a.version).at(0) ?? null;
}

/**
 * The fee parameters for a contract's fee type under a version.
 * @param v the version in force
 * @param feeType the contract's fee schedule reference (Task 013 `feeScheduleRef`)
 * @returns the parameters, or the reason they cannot be used
 */
export function paramsFor(
  v: FeeVersion,
  feeType: string | null,
): { ok: true; params: FeeParams } | { ok: false; reason: string } {
  const p = feeType === null ? undefined : v.feeTypes[feeType];
  if (!p)
    return { ok: false, reason: `no fee rules for fee type ${feeType ?? "(none published)"}` };
  if (p.formula !== FORMULA || p.exponent !== 1)
    return { ok: false, reason: "fee parameters outside the documented formula (exponent 1)" };
  return { ok: true, params: p };
}
