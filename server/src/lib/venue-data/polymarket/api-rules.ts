/**
 * Task 013 — a Gamma market's settlement and trading fields, read as the
 * API publishes them, for the contract specification. Absent or malformed
 * values are null, never defaulted.
 */

import type { ApiRules } from "../model.ts";

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** `umaResolutionStatuses` arrives as a JSON string list. */
function statuses(v: unknown): string[] {
  let x: unknown = v;
  if (typeof v === "string") {
    try {
      x = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
}

/**
 * The settlement and trading fields of one Gamma market.
 * @param m the market object as Gamma returns it
 */
export function apiRulesOf(m: Json): ApiRules {
  const end = str(m["endDate"]);
  const endMs = end === null ? NaN : Date.parse(end);
  return {
    marketRef: str(m["id"]),
    resolutionSource: str(m["resolutionSource"]),
    resolutionMechanism: str(m["resolutionMechanism"]),
    resolvedBy: str(m["resolvedBy"]),
    oracleBondUsd: num(m["umaBond"]),
    challengeSeconds: num(m["customLiveness"]),
    fallbackResolution: str(m["fallbackResolutionType"]),
    clearBookOnStart: typeof m["clearBookOnStart"] === "boolean" ? m["clearBookOnStart"] : null,
    inPlayDelaySeconds: num(m["secondsDelay"]),
    feeType: str(m["feeType"]),
    endDate: Number.isFinite(endMs) ? endMs : null,
    resolutionStatuses: statuses(m["umaResolutionStatuses"]),
  };
}
