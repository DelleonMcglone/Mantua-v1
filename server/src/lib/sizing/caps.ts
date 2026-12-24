/**
 * Task 018 — the caps on a size, in the order they are applied:
 * conservative capacity (Task 017); the venue's maximum order and position
 * limit (Task 013); then the owner's limits as shares of capital — per
 * position, per game, per team, per day, per week, total NFL exposure —
 * and available capital. Each is turned into contracts at the net
 * effective price. Existing exposure counts against each limit. Pure.
 */

import type { PortfolioState } from "./portfolio.ts";
import type { RiskSettings } from "./settings.ts";
import type { CapValue, Opportunity } from "./types.ts";

const DAY = 86_400_000;

/**
 * @param o the opportunity
 * @param price the net effective price per contract at the proposed size
 * @param pf the portfolio at as_of
 * @param s the settings in force
 * @returns every cap, in application order
 */
export function capsFor(
  o: Opportunity,
  price: number,
  pf: PortfolioState,
  s: RiskSettings,
): CapValue[] {
  const capital = pf.capitalUsd();
  const dayStart = Math.floor(o.asOf / DAY) * DAY;
  const room = (limitPct: number, used: number) =>
    Math.max(Math.floor((limitPct * capital - used) / price + 1e-9), 0);
  const held = pf
    .positions()
    .filter((p) => p.contractId === o.contractId)
    .reduce((a, p) => a + p.contracts, 0);
  const pct = (x: number) => `${String(Math.round(x * 1000) / 10)}% of capital`;
  return [
    {
      name: "conservative capacity",
      contracts: o.conservativeCapacity,
      note: "Task 017: net EV positive at the interval's low bound",
    },
    {
      name: "venue maximum order",
      contracts: o.maxOrder,
      note: o.maxOrder === null ? "not published by the venue" : "Task 013",
    },
    {
      name: "venue position limit",
      contracts: o.positionLimit === null ? null : Math.max(o.positionLimit - held, 0),
      note:
        o.positionLimit === null
          ? "not published by the venue"
          : "Task 013, less the position held and buy orders not yet filled",
    },
    {
      name: "maximum per position",
      contracts: room(
        s.maxPctPerPosition,
        pf.exposureUsd((p) => p.contractId === o.contractId),
      ),
      note: pct(s.maxPctPerPosition),
    },
    {
      name: "maximum per game",
      contracts: room(
        s.maxPctPerGame,
        pf.exposureUsd((p) => p.gameId === o.gameId),
      ),
      note: pct(s.maxPctPerGame),
    },
    {
      name: "maximum per team",
      contracts: room(
        s.maxPctPerTeam,
        pf.exposureUsd((p) => p.teamKey === o.teamKey),
      ),
      note: pct(s.maxPctPerTeam),
    },
    {
      name: "maximum per day",
      contracts: room(s.maxPctPerDay, pf.committedSince(dayStart)),
      note: pct(s.maxPctPerDay),
    },
    {
      name: "maximum per week",
      contracts: room(s.maxPctPerWeek, pf.committedSince(o.asOf - 7 * DAY)),
      note: pct(s.maxPctPerWeek),
    },
    {
      name: "maximum NFL exposure",
      contracts: room(s.maxPctNflExposure, pf.exposureUsd()),
      note: pct(s.maxPctNflExposure),
    },
    {
      name: "available capital",
      contracts: Math.max(Math.floor(pf.availableUsd() / price + 1e-9), 0),
      note: "capital not committed to open positions or buy orders not yet filled",
    },
  ];
}

/**
 * The smallest applicable cap; the first in order wins a tie.
 * @param caps the caps in application order
 */
export function tightest(caps: readonly CapValue[]): { name: string; contracts: number } | null {
  let best: { name: string; contracts: number } | null = null;
  for (const c of caps)
    if (c.contracts !== null && (best === null || c.contracts < best.contracts))
      best = { name: c.name, contracts: c.contracts };
  return best;
}
