/**
 * Task 024 — where capital is allocated, and how much of each Task 018
 * limit is used.
 *
 *   capital    equity, cash, capital in open positions at cost and at
 *              exit value, pending settlement, available
 *              (an archived account's positions are in these figures and
 *              against the limits, but not in equity)
 *   by group   cost and exit value by venue, account, game, team, week,
 *              contract type, call type, signal version and thesis
 *   limits     each Task 018 limit: used, remaining, the share used, and
 *              whether it is fine, past the warning level or breached.
 *              A limit changed while positions are open shows the breach;
 *              nothing is forced.
 *
 * One account type at a time. Dollars at risk are what was paid, fees
 * included, as Task 018 counts exposure. Pure.
 */

import type { RiskSettings } from "../sizing/settings.ts";
import { keyOf, r2, r4, type AllocationKey, type ExposurePosition } from "./types.ts";

export interface Capital {
  equity: number;
  cash: number;
  available: number;
  /** What archived accounts' positions cost: they are not in equity. */
  archivedAtCost?: number;
}
const DAY = 86_400_000;
const WEEK = 7 * DAY;
const sum = (ps: readonly ExposurePosition[], f: (p: ExposurePosition) => number): number =>
  ps.reduce((a, p) => a + f(p), 0);

/** @param capital equity, cash and available from Tasks 022 and 023 @param positions the open positions */
export function capitalView(capital: Capital, positions: readonly ExposurePosition[]) {
  const open = positions.filter((p) => !p.pending);
  return {
    equity: r2(capital.equity),
    cash: r2(capital.cash),
    available: r2(capital.available),
    inPositionsAtCost: r2(sum(open, (p) => p.cost)),
    /** The part of the positions, at cost, held by archived accounts: against the limits, not in equity. */
    inArchivedAccounts: r2(capital.archivedAtCost ?? 0),
    /** Positions with no value at all count at cost here; `stale` lists marks that are not current. */
    inPositionsAtExit: r2(sum(open, (p) => p.exitValue ?? p.cost)),
    pendingSettlement: r2(
      sum(
        positions.filter((p) => p.pending),
        (p) => p.cost,
      ),
    ),
    stale: positions.filter((p) => p.stale).map((p) => p.contractId),
  };
}

/** Cost and exit value by one allocation key, largest first, with each group's share of capital in positions. */
export function allocationBy(positions: readonly ExposurePosition[], key: AllocationKey) {
  const total = sum(positions, (p) => p.cost);
  return [...new Set(positions.map((p) => keyOf(p, key)))]
    .map((g) => {
      const mine = positions.filter((p) => keyOf(p, key) === g);
      const cost = sum(mine, (p) => p.cost);
      return {
        group: g,
        positions: mine.length,
        cost: r2(cost),
        exitValue: r2(sum(mine, (p) => p.exitValue ?? p.cost)),
        share: total > 0 ? r4(cost / total) : 0,
      };
    })
    .sort((a, b) => b.cost - a.cost || a.group.localeCompare(b.group));
}

export interface LimitUse {
  limit: string;
  /** What the limit applies to: a contract, game or team, or the whole portfolio. */
  scope: string;
  limitUsd: number;
  usedUsd: number;
  remainingUsd: number;
  usedShare: number;
  status: "ok" | "warning" | "breached";
  /** The positions that count against it. */
  contracts: string[];
}

/**
 * @param capitalUsd the capital the percentage limits are measured against (equity)
 * @param positions the open positions
 * @param s Task 018's limits in force
 * @param asOf unix ms
 * @param warnLevel the share of a limit at which it warns
 * @returns every limit in use: the most used scope of each per-position, per-game and per-team limit, and the portfolio-wide ones
 */
export function limitUsage(
  capitalUsd: number,
  positions: readonly ExposurePosition[],
  s: RiskSettings,
  asOf: number,
  warnLevel: number,
): LimitUse[] {
  const use = (
    limit: string,
    scope: string,
    pct: number,
    mine: readonly ExposurePosition[],
  ): LimitUse => {
    const limitUsd = pct * capitalUsd;
    const used = sum(mine, (p) => p.cost);
    const share = limitUsd > 0 ? used / limitUsd : used > 0 ? Infinity : 0;
    return {
      limit,
      scope,
      limitUsd: r2(limitUsd),
      usedUsd: r2(used),
      remainingUsd: r2(Math.max(limitUsd - used, 0)),
      usedShare: Number.isFinite(share) ? r4(share) : 9999,
      status: share > 1 + 1e-9 ? "breached" : share >= warnLevel ? "warning" : "ok",
      contracts: [...new Set(mine.map((p) => p.contractId))],
    };
  };
  const each = (limit: string, pct: number, key: AllocationKey): LimitUse[] =>
    [...new Set(positions.map((p) => keyOf(p, key)))].map((g) =>
      use(
        limit,
        g,
        pct,
        positions.filter((p) => keyOf(p, key) === g),
      ),
    );
  // one row for a contract, whichever accounts hold it, as the order check counts it
  const contracts = new Map<string, ExposurePosition[]>();
  for (const p of positions) {
    const key = JSON.stringify([p.venue, p.contractId]);
    contracts.set(key, [...(contracts.get(key) ?? []), p]);
  }
  const dayStart = Math.floor(asOf / DAY) * DAY;
  return [
    ...[...contracts.values()].map((ps) =>
      use("maximum per position", ps[0]?.contractId ?? "", s.maxPctPerPosition, ps),
    ),
    ...each("maximum per game", s.maxPctPerGame, "game"),
    ...each("maximum per team", s.maxPctPerTeam, "team"),
    use(
      "maximum per day",
      "opened today",
      s.maxPctPerDay,
      positions.filter((p) => p.openedAt >= dayStart),
    ),
    use(
      "maximum per week",
      "opened in the last 7 days",
      s.maxPctPerWeek,
      positions.filter((p) => p.openedAt >= asOf - WEEK),
    ),
    use("maximum NFL exposure", "all open positions", s.maxPctNflExposure, positions),
  ];
}
