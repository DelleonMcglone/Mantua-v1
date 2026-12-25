/**
 * Task 026 — `risk_status`: every limit of the policy in force, how much
 * of it is used, and which drawdown and loss responses are on.
 *
 *   position limits    Task 024's use of each Task 018 limit
 *   factor, signal,    capital on each value against its share of equity,
 *   venue, settlement  when the policy sets one
 *   loss limits        the day's, week's and season's realized plus
 *                      unrealized loss, a position with no buyers or not
 *                      yet paid at its last value, against its share of the
 *                      equity at the period's start (Task 023), or the money
 *                      the accounts opened with when there was none
 *                      (`loss-base.ts`); a loss on no money is a breach
 *   drawdown           today's drawdown (time-weighted) and the levels it
 *                      has passed
 *   capital floor      equity against the floor, when one is set
 *
 * Responses: each drawdown level passed turns its response on; equity
 * below the floor, or a breached loss limit, stops new Actionable calls.
 * A breach never forces an exit or a trade. No account, no response. Pure.
 */

import type { LimitUse } from "../exposure/allocation.ts";
import type { Limits, Response } from "./policy.ts";

export interface StatusInput {
  accounts: number;
  equity: number;
  limits: Limits & { policyVersion: number };
  positionLimits: readonly LimitUse[];
  /** Capital on each value of each key (Task 024's shares), and the contracts behind it. */
  capitalBy: Record<
    "factor" | "signal" | "venue" | "settlementSource",
    { name: string; capital: number; contracts: string[] }[]
  >;
  /** Each period's P&L (realized + change in unrealized) and the equity it started from, or opened with (`loss-base.ts`). */
  losses: Record<"day" | "week" | "season", { pnl: number; startEquity: number }>;
  drawdownPct: number;
}
export interface ActiveResponse {
  response: Response;
  because: string;
  kellyMultiplier?: number;
}
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const pct = (x: number): string => `${String(Math.round(x * 1000) / 10)}%`;

/** @param i what Tasks 023 and 024 measured, and the policy in force */
export function riskStatus(i: StatusInput) {
  const l = i.limits;
  const row = (
    limit: string,
    scope: string,
    usedUsd: number,
    limitPct: number,
    contracts: string[] = [],
  ) => {
    const limitUsd = limitPct * i.equity;
    const share = limitUsd > 0 ? usedUsd / limitUsd : usedUsd > 0 ? 9999 : 0;
    return {
      limit,
      scope,
      usedUsd: r4(usedUsd),
      limitUsd: r4(limitUsd),
      share: r4(share),
      status: share > 1 + 1e-9 ? "breached" : share >= l.warnLevel ? "warning" : "ok",
      contracts,
    };
  };
  const per = [
    ["maximum per factor", "factor", l.maxPctPerFactor],
    ["maximum per signal", "signal", l.maxPctPerSignal],
    ["maximum per venue", "venue", l.maxPctPerVenue],
    ["maximum per settlement source", "settlementSource", l.maxPctPerSettlementSource],
  ] as const;
  const loss = [
    ["daily loss limit", "day", l.maxLossPctPerDay],
    ["NFL-week loss limit", "week", l.maxLossPctPerWeek],
    ["season loss limit", "season", l.maxLossPctPerSeason],
  ] as const;
  const rows = [
    ...i.positionLimits.map((u) => ({
      limit: u.limit,
      scope: u.scope,
      usedUsd: u.usedUsd,
      limitUsd: u.limitUsd,
      share: u.usedShare,
      status: u.status,
      contracts: u.contracts,
    })),
    ...per.flatMap(([name, key, p]) =>
      p === null
        ? []
        : i.capitalBy[key]
            .filter((x) => x.name !== "unattributed" && x.name !== "none")
            .map((x) => row(name, x.name, x.capital, p, x.contracts)),
    ),
    ...loss.flatMap(([name, key, p]) => {
      if (p === null) return [];
      const x = i.losses[key];
      const limitUsd = p * x.startEquity;
      const used = Math.max(-x.pnl, 0);
      const share = limitUsd > 0 ? used / limitUsd : used > 0 ? 9999 : 0;
      return [
        {
          limit: name,
          scope: key,
          usedUsd: r4(used),
          limitUsd: r4(limitUsd),
          share: r4(share),
          status: share > 1 + 1e-9 ? "breached" : share >= l.warnLevel ? "warning" : "ok",
          contracts: [] as string[],
        },
      ];
    }),
  ];
  const dd = -Math.min(i.drawdownPct, 0);
  const passed = i.accounts === 0 ? [] : l.drawdownResponses.filter((r) => dd >= r.level - 1e-12);
  const floorBelow = i.accounts > 0 && l.capitalFloorUsd !== null && i.equity < l.capitalFloorUsd;
  const responses: ActiveResponse[] = [
    ...passed.map((r) => ({
      response: r.response,
      because: `drawdown ${pct(dd)} passed the ${pct(r.level)} level`,
      ...(r.kellyMultiplier === undefined ? {} : { kellyMultiplier: r.kellyMultiplier }),
    })),
    ...(floorBelow
      ? [
          {
            response: "stop_actionable" as const,
            because: `equity ${String(r4(i.equity))} is below the capital floor of ${String(l.capitalFloorUsd)}`,
          },
        ]
      : []),
    ...rows
      .filter((r) => r.status === "breached" && loss.some(([n]) => n === r.limit))
      .map((r) => ({
        response: "stop_actionable" as const,
        because: `the ${r.limit} is breached`,
      })),
  ];
  return {
    policyVersion: l.policyVersion,
    accounts: i.accounts,
    limits: rows,
    warnings: rows.filter((r) => r.status === "warning"),
    breaches: rows.filter((r) => r.status === "breached"),
    drawdown: { currentPct: r4(dd), level: passed.at(-1)?.level ?? null },
    capitalFloor: { floorUsd: l.capitalFloorUsd, equity: r4(i.equity), below: floorBelow },
    responses,
  };
}
export type RiskStatus = ReturnType<typeof riskStatus>;
