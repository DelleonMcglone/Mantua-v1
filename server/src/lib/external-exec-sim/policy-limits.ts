/**
 * The owner's risk policy (`docs/risk/policy.json`, through `readPolicy`)
 * as the simulator applies it. No limit is written here or anywhere in this
 * directory, and nothing in this directory takes a policy from a caller: a
 * caller's own limits are applied beside these, so they can only be
 * stricter.
 *
 * What the policy holds that the simulator does not check:
 *  - a limit per factor, signal, venue or settlement source, and the weekly
 *    risk budget (`weeklyRiskBudgetPct`; the executor cannot compute a bad
 *    week). None is set today. If the owner sets one, every order is refused
 *    until the check exists (`UNCHECKED`);
 *  - the two Kelly caps, which sizing applies and an order arrives without.
 *    `maxKellyStake` bounds one stake and `totalKellyBudget` the new stakes of
 *    one slate: neither can bind while it is at least the position or the day
 *    limit, which are applied. If one is set lower, every order is refused;
 *  - the concentration thresholds (factor, signal, team, venue). They raise
 *    an alert when passed and stop nothing, here as in `exposure/monitor.ts`;
 *  - the loss limits and drawdown responses. They are answers to an
 *    account's P&L (`risk/status.ts`), which a simulation run does not have:
 *    they are not applied.
 * What the simulator needs that the policy does not hold: the open-order
 * count, a position limit in contracts and the number of attempts. Those are
 * simulation settings the caller must give (`ExecLimits`, `maxAttempts`).
 */

import { limitsAt, readPolicy, type Limits, type Policy } from "../risk/policy.ts";
import type { Micro } from "./types.ts";

export type PolicyLimits = Limits & { policyVersion: number };

/** Limits the simulator applies as a share of capital: each must be a usable share. */
const SHARES = [
  "maxPctPerPosition",
  "maxPctPerGame",
  "maxPctPerTeam",
  "maxPctPerDay",
  "maxPctPerWeek",
  "maxPctNflExposure",
] as const;

/** Limits no check here can compute: when one is set, nothing is let through. */
const UNCHECKED = [
  "maxPctPerFactor",
  "maxPctPerSignal",
  "maxPctPerVenue",
  "maxPctPerSettlementSource",
  "weeklyRiskBudgetPct",
] as const;

/** A limit no check here computes, and the applied limit that keeps it from binding. */
const COVERED = [
  ["maxKellyStake", "maxPctPerPosition"],
  ["totalKellyBudget", "maxPctPerDay"],
] as const;

/** The policy as committed. The one way this directory gets a limit. */
export const committedPolicy = (): Policy => readPolicy();

/**
 * The policy's limits in force at a time, checked.
 * @param p the policy, from `committedPolicy`
 * @param now unix ms
 * @throws when a share is not a number from 0 to 1, or the policy sets a limit this module cannot check
 */
export function policyLimitsAt(p: Policy, now: number): PolicyLimits {
  const l = limitsAt(now, p);
  for (const k of SHARES) {
    const v: unknown = l[k];
    if (typeof v !== "number" || !(v >= 0 && v <= 1))
      throw new Error(`the risk policy's ${k} is not a share from 0 to 1`);
  }
  for (const k of UNCHECKED)
    if ((l[k] as unknown) !== null)
      throw new Error(`the risk policy sets ${k}, which the simulator cannot check`);
  for (const [k, by] of COVERED) {
    const v: unknown = l[k];
    if (v !== null && !(typeof v === "number" && v >= l[by]))
      throw new Error(`the risk policy sets ${k} below ${by}, which the simulator cannot check`);
  }
  const floor: unknown = l.capitalFloorUsd;
  if (floor !== null && !(typeof floor === "number" && Number.isFinite(floor)))
    throw new Error("the risk policy's capital floor is not a number");
  return l;
}

/** A share of an amount, rounded down (to a millionth of the share). */
const shareOf = (pct: number, capital: Micro): Micro =>
  (BigInt(Math.floor(pct * 1e6)) * capital) / 1_000_000n;

/** The policy's limits in dollars for the executor, which knows contracts but not games or teams. */
export interface PolicyCaps {
  readonly position: Micro;
  readonly day: Micro;
  readonly week: Micro;
  readonly total: Micro;
}

/**
 * @param l the limits in force
 * @param capital the capital the shares are taken of
 * @returns the dollar limits; all zero when capital is below the policy's floor
 */
export function capsOf(l: PolicyLimits, capital: Micro): PolicyCaps {
  const floor = l.capitalFloorUsd;
  const base = floor !== null && Number(capital) < floor * 1e6 ? 0n : capital;
  return {
    position: shareOf(l.maxPctPerPosition, base),
    day: shareOf(l.maxPctPerDay, base),
    week: shareOf(l.maxPctPerWeek, base),
    total: shareOf(l.maxPctNflExposure, base),
  };
}
