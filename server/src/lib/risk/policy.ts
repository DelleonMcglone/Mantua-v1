/**
 * Task 026 — the risk policy (`docs/risk/policy.json`): the one place
 * every limit is defined. Tasks 018, 020 and 024 read their limits from
 * here. Nothing in the code writes the policy: changes are the owner's.
 *
 * A version in force is the latest accepted one whose effectiveFrom has
 * come. A version is accepted when it only tightens the one before, or
 * when it loosens anything and carries the owner's confirmation and note
 * and takes effect at least the loosening delay after it was recorded
 * (`changes.ts`). A refused version never takes effect. Pure apart from
 * reading the file.
 */

import { readFileSync } from "node:fs";
import { looseningsOf } from "./changes.ts";

export type Response = "reduce_kelly" | "require_investigate" | "stop_actionable";
export interface DrawdownResponse {
  level: number;
  response: Response;
  kellyMultiplier?: number;
}
export interface Limits {
  maxPctPerPosition: number;
  maxPctPerGame: number;
  maxPctPerTeam: number;
  maxPctPerDay: number;
  maxPctPerWeek: number;
  maxPctNflExposure: number;
  maxPctPerFactor: number | null;
  maxPctPerSignal: number | null;
  maxPctPerVenue: number | null;
  maxPctPerSettlementSource: number | null;
  warnLevel: number;
  weeklyRiskBudgetPct: number | null;
  badWeekPercentile: number;
  concentration: {
    factor: number | null;
    signal: number | null;
    team: number | null;
    venue: number | null;
  };
  maxLossPctPerDay: number | null;
  maxLossPctPerWeek: number | null;
  maxLossPctPerSeason: number | null;
  drawdownResponses: DrawdownResponse[];
  capitalFloorUsd: number | null;
  drawdownListThreshold: number;
  /** D-177: the most of capital all new stakes on a slate may take together (null before version 3). */
  totalKellyBudget: number | null;
  /** D-177: the full-Kelly stake is never taken above this share of capital (null before version 3). */
  maxKellyStake: number | null;
}
export interface PolicyVersion {
  version: number;
  recordedAt: number;
  effectiveFrom: number;
  setBy: string;
  ownerConfirmed: boolean;
  note: string;
  limits: Limits;
}
export interface Policy {
  looseningDelayHours: number;
  versions: PolicyVersion[];
  /** Versions that loosen without the owner's confirmation, note or delay: never in force. */
  refused: { version: number; why: string }[];
}
export const POLICY_URL = new URL("../../../../docs/risk/policy.json", import.meta.url);

/** @param url where the policy is (injectable for tests) */
export function readPolicy(url: URL = POLICY_URL): Policy {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    changeRules: { looseningDelayHours: number };
    versions: (Omit<PolicyVersion, "recordedAt" | "effectiveFrom" | "limits"> & {
      limits: Omit<Limits, "totalKellyBudget" | "maxKellyStake"> &
        Partial<Pick<Limits, "totalKellyBudget" | "maxKellyStake">>;
      recordedAt: string;
      effectiveFrom: string;
    })[];
  };
  const all = doc.versions
    .map((v) => ({
      ...v,
      // a limit a version does not name is not set (versions before D-177 name neither Kelly cap)
      limits: { totalKellyBudget: null, maxKellyStake: null, ...v.limits },
      recordedAt: Date.parse(v.recordedAt),
      effectiveFrom: Date.parse(v.effectiveFrom),
    }))
    .sort((a, b) => a.version - b.version);
  const delay = doc.changeRules.looseningDelayHours * 3_600_000;
  const accepted: PolicyVersion[] = [];
  const refused: Policy["refused"] = [];
  for (const v of all) {
    const before = accepted.at(-1);
    const loosens = before ? looseningsOf(before.limits, v.limits) : [];
    const why =
      loosens.length === 0
        ? null
        : !v.ownerConfirmed || !v.note.trim()
          ? `loosens ${loosens.join(", ")} without the owner's confirmation and note`
          : v.effectiveFrom < v.recordedAt + delay
            ? `loosens ${loosens.join(", ")} sooner than ${String(doc.changeRules.looseningDelayHours)} hours after it was recorded`
            : null;
    if (why) refused.push({ version: v.version, why });
    else accepted.push(v);
  }
  return { looseningDelayHours: doc.changeRules.looseningDelayHours, versions: accepted, refused };
}

/** The version in force at a time; the first accepted one before any is in force. */
export function policyAt(p: Policy, t: number): PolicyVersion {
  const v = p.versions.filter((x) => x.effectiveFrom <= t).at(-1) ?? p.versions.at(0);
  if (!v) throw new Error("the risk policy has no accepted version");
  return v;
}

/** The limits in force at a time, from the committed policy. */
export const limitsAt = (
  t: number,
  p: Policy = readPolicy(),
): Limits & { policyVersion: number } => {
  const v = policyAt(p, t);
  return { ...v.limits, policyVersion: v.version };
};
