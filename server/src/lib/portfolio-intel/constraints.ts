/**
 * PORT-03 — the hard limits a set of proposed stakes must satisfy, checked
 * in one place. The optimizer searches with this function and its output
 * is verified with it again, so no allocation leaves that the checker has
 * not passed.
 *
 * Every limit is the risk policy's (`risk/policy.ts`, read from
 * docs/risk/policy.json by the caller): nothing here defines or loosens a
 * limit. Exposure is dollars at cost, fees included, as Task 018 counts
 * it. An event counts once whatever venue holds it, so the per-game limit
 * covers the same game on two venues. The policy's total-exposure limit is
 * named for the NFL; it is applied here to every open position in every
 * league, which can only be tighter.
 *
 * A limit the existing portfolio already breaches is satisfied by a
 * proposal only when the proposal adds nothing to it. Pure.
 */

import type { Limits } from "../risk/policy.ts";
import { r2, type IntelPosition } from "./types.ts";

export interface HardLimit {
  limit: string;
  scope: string;
  limitUsd: number;
  /** Existing and proposed together. */
  usedUsd: number;
  /** The proposed part. */
  addedUsd: number;
  ok: boolean;
}

export interface LimitInput {
  asOf: number;
  /** The capital the percentage limits are measured against (equity). */
  capitalUsd: number;
  availableUsd: number;
  existing: readonly IntelPosition[];
  /** The proposed new stakes, each opened at as_of. */
  added: readonly IntelPosition[];
  limits: Limits;
  /** The conservative bad-week loss of existing and proposed together, when it has been simulated. */
  badWeekLossUsd?: number | null;
  /** The same for the existing portfolio alone. */
  badWeekLossBeforeUsd?: number | null;
}

const DAY = 86_400_000;
const EPS = 1e-6;
const cost = (ps: readonly IntelPosition[]): number => ps.reduce((a, p) => a + p.costUsd, 0);

/** @param i the portfolio, the proposed stakes and the policy's limits @returns every hard limit, in a fixed order */
export function hardLimits(i: LimitInput): HardLimit[] {
  const l = i.limits;
  const out: HardLimit[] = [];
  const push = (
    limit: string,
    scope: string,
    limitUsd: number,
    existing: readonly IntelPosition[],
    added: readonly IntelPosition[],
  ) => {
    const addedUsd = cost(added);
    const usedUsd = cost(existing) + addedUsd;
    out.push({
      limit,
      scope,
      limitUsd: r2(Math.max(limitUsd, 0)),
      usedUsd: r2(usedUsd),
      addedUsd: r2(addedUsd),
      ok: addedUsd <= EPS || usedUsd <= Math.max(limitUsd, 0) + EPS,
    });
  };
  const each = (
    limit: string,
    pct: number | null,
    key: (p: IntelPosition) => string | null,
  ): void => {
    if (pct === null) return;
    const scopes = [...new Set([...i.existing, ...i.added].map(key))]
      .filter((s): s is string => s !== null)
      .sort();
    for (const s of scopes)
      push(
        limit,
        s,
        pct * i.capitalUsd,
        i.existing.filter((p) => key(p) === s),
        i.added.filter((p) => key(p) === s),
      );
  };
  each("maximum per position", l.maxPctPerPosition, (p) => p.contractId);
  each("maximum per game", l.maxPctPerGame, (p) => p.eventId);
  each("maximum per team", l.maxPctPerTeam, (p) => p.teamKey);
  each("maximum per venue", l.maxPctPerVenue, (p) => p.venue);
  const dayStart = Math.floor(i.asOf / DAY) * DAY;
  push(
    "maximum per day",
    "opened today",
    l.maxPctPerDay * i.capitalUsd,
    i.existing.filter((p) => p.openedAt >= dayStart),
    i.added,
  );
  push(
    "maximum per week",
    "opened in the last 7 days",
    l.maxPctPerWeek * i.capitalUsd,
    i.existing.filter((p) => p.openedAt >= i.asOf - 7 * DAY),
    i.added,
  );
  push(
    "maximum total exposure",
    "all open positions, every league",
    l.maxPctNflExposure * i.capitalUsd,
    i.existing,
    i.added,
  );
  if (l.totalKellyBudget !== null)
    push("total Kelly budget", "new stakes", l.totalKellyBudget * i.capitalUsd, [], i.added);
  push("available capital", "new stakes", i.availableUsd, [], i.added);
  if (l.capitalFloorUsd !== null && i.capitalUsd < l.capitalFloorUsd)
    push("capital floor", "capital is below the floor: no new stakes", 0, [], i.added);
  if (l.weeklyRiskBudgetPct !== null && i.badWeekLossUsd != null) {
    const limitUsd = l.weeklyRiskBudgetPct * i.capitalUsd;
    const before = i.badWeekLossBeforeUsd ?? 0;
    out.push({
      limit: "weekly risk budget",
      scope: "conservative bad-week loss",
      limitUsd: r2(limitUsd),
      usedUsd: r2(i.badWeekLossUsd),
      addedUsd: r2(i.badWeekLossUsd - before),
      ok: cost(i.added) <= EPS || i.badWeekLossUsd <= limitUsd + EPS,
    });
  }
  return out;
}

/** The limits a proposal does not satisfy. */
export const violations = (ls: readonly HardLimit[]): HardLimit[] => ls.filter((x) => !x.ok);
