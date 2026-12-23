/**
 * PORT-03 — the hard limits a set of proposed stakes must satisfy. The
 * optimizer searches with this function and its output is verified with
 * it again, so no allocation leaves that the checker has not passed.
 *
 * What is checked here, from the risk policy's limits (`risk/policy.ts`,
 * docs/risk/policy.json; nothing here defines or loosens a limit):
 *   per position, per game, per team, per venue (when set), per day, per
 *   week, total exposure, the total Kelly budget (when set), available
 *   capital, the capital floor (when set) and the weekly risk budget
 *   (when set and the bad-week loss has been simulated).
 *
 * What is NOT checked here, and how it is covered instead:
 *   - per factor, per signal and per settlement source: a position here
 *     carries none of the three, so they cannot be evaluated. When the
 *     policy sets any of them (`unevaluatedLimits`), the checker fails
 *     every proposal that adds a stake, and the optimizer refuses.
 *   - any key of the policy's limits that is not on the explicit lists
 *     below (a limit added to the policy later): the same. A limit is
 *     evaluated here only when someone has listed how.
 *   - the loss limits (day, week, season) and the drawdown responses: they
 *     need the account's P&L and drawdown history. They reach the
 *     optimizer as the policy's active responses (`risk/status.ts`),
 *     applied to the sizing settings by `context.ts` with
 *     `risk/responses.ts` `sizingWith`: a reduced Kelly fraction, or a
 *     stop that sizes nothing.
 *   - the policy's `concentration` thresholds: the exposure monitor
 *     (`exposure/monitor.ts`) raises a warning past them; they are alert
 *     levels, not limits, and no stake is sized against them here.
 *
 * Exposure is dollars at cost, fees included, as Task 018 counts it. An
 * event counts once whatever venue holds it, so the per-game limit covers
 * the same game on two venues. The policy's total-exposure limit is named
 * for the NFL; it is applied here to every open position in every league,
 * which can only be tighter.
 *
 * A limit the existing portfolio already breaches is satisfied by a
 * proposal only when the proposal adds nothing to it. Pure.
 */

import type { Limits } from "../risk/policy.ts";
import { percentileProblem } from "./scenario-risk.ts";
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

/** Limits the policy can set that this checker has no data for: set, they fail every new stake. */
const UNEVALUATED: Readonly<Record<string, string>> = {
  maxPctPerFactor: "maximum per factor",
  maxPctPerSignal: "maximum per signal",
  maxPctPerSettlementSource: "maximum per settlement source",
};
/**
 * Every other key of the policy's limits this module knows, and how it is
 * covered. A key that is on neither list and is not null is a limit
 * nobody here has thought about: it is treated as unevaluated.
 */
const KNOWN: readonly string[] = [
  // checked by `hardLimits`
  "maxPctPerPosition",
  "maxPctPerGame",
  "maxPctPerTeam",
  "maxPctPerVenue",
  "maxPctPerDay",
  "maxPctPerWeek",
  "maxPctNflExposure",
  "totalKellyBudget",
  "capitalFloorUsd",
  "weeklyRiskBudgetPct",
  "badWeekPercentile",
  // the cap on the Kelly stake: applied by the optimizer through the sizing settings, which take it from the policy
  "maxKellyStake",
  // reach the optimizer as the policy's active responses (`context.ts`)
  "maxLossPctPerDay",
  "maxLossPctPerWeek",
  "maxLossPctPerSeason",
  "drawdownResponses",
  // warning and listing levels, knowingly not limits here (`exposure/monitor.ts` raises the warnings)
  "warnLevel",
  "concentration",
  "drawdownListThreshold",
  // not a limit: the version the limits came from
  "policyVersion",
];
const CONCENTRATION: readonly string[] = ["factor", "signal", "team", "venue"];

/**
 * The limits the policy sets that this checker does not evaluate: the
 * three it has no data for, and any key it does not know at all (a limit
 * added to the policy after this was written). Anything but null counts
 * as set.
 * @param l the policy's limits in force
 * @returns their names; empty when every limit the policy sets is one this module evaluates or knowingly treats as a warning
 */
export function unevaluatedLimits(l: Limits): string[] {
  const own = Object.entries(l as unknown as Record<string, unknown>);
  const named = Object.keys(UNEVALUATED)
    .filter((k) => (l as unknown as Record<string, unknown>)[k] !== null)
    .map((k) => UNEVALUATED[k]);
  const unknown = own
    .filter(([k, v]) => !Object.hasOwn(UNEVALUATED, k) && !KNOWN.includes(k) && v !== null)
    .map(([k]) => `${k} (a limit this optimizer does not know)`);
  const c: unknown = l.concentration;
  const inner =
    c !== null && typeof c === "object"
      ? Object.entries(c)
          .filter(([k, v]) => !CONCENTRATION.includes(k) && v !== null)
          .map(([k]) => `concentration.${k} (a limit this optimizer does not know)`)
      : ["concentration (not readable)"];
  return [...named, ...unknown, ...inner];
}

/** Why a set of limits cannot be used, or null. A limit that is not a number would compare as false or be skipped. */
export function limitsProblem(l: Limits): string | null {
  const share = (x: unknown): boolean => typeof x === "number" && Number.isFinite(x) && x >= 0;
  const required = [
    "maxPctPerPosition",
    "maxPctPerGame",
    "maxPctPerTeam",
    "maxPctPerDay",
    "maxPctPerWeek",
    "maxPctNflExposure",
  ] as const;
  const optional = [
    "maxPctPerVenue",
    "weeklyRiskBudgetPct",
    "totalKellyBudget",
    "capitalFloorUsd",
  ] as const;
  const bad = [
    ...required.filter((k) => !share(l[k])),
    ...optional.filter((k) => l[k] !== null && !share(l[k])),
  ];
  if (bad.length > 0) return `the policy's ${bad.join(", ")} is not a number of zero or more`;
  return percentileProblem(l.badWeekPercentile);
}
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
  // a limit the policy sets but nothing here can measure: no new stake passes it
  for (const name of unevaluatedLimits(l))
    push(name, "cannot be evaluated here: no new stakes", 0, [], i.added);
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
