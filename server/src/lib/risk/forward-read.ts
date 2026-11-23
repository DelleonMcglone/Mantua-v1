/**
 * Task 026 — the forward simulation's inputs from stored data, by the
 * documented assumptions (`docs/risk/forward-config.json`): today's
 * equity and peak (the drawdown history), the open positions with their
 * consensus probabilities (Task 024's reader), the recent weekly number
 * of Actionable calls and a typical one (Task 020's record), the weeks
 * left in the season (the schedule), the same-week correlation (Task
 * 024's model), the Kelly fraction (Task 018) and the policy's limits and
 * responses. Read-only.
 */

import { readFileSync } from "node:fs";
import { and, eq, gt, gte, max } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import { modelAt, readModels } from "../exposure/correlation-model.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import type { AccountType } from "../ledger/types.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import type { Facts } from "../trade-quality/types.ts";
import { forwardTable } from "./forward.ts";
import { limitsAt } from "./policy.ts";
import type { drawdownsAt } from "./series-read.ts";

export const FORWARD_URL = new URL("../../../../docs/risk/forward-config.json", import.meta.url);
const WEEK = 7 * 86_400_000;
type Config = {
  seed: number;
  simulations: number;
  levels: number[];
  kellyFractions: number[];
  activityLookbackWeeks: number;
  highCostMultiplier: number;
};
const mean = (xs: number[], d: number) =>
  xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : d;

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param dd the account type's drawdown history at as_of
 */
export async function forwardAt(
  db: DB,
  type: AccountType,
  asOf: number,
  dd: Awaited<ReturnType<typeof drawdownsAt>>,
) {
  const cfg = JSON.parse(readFileSync(FORWARD_URL, "utf8")) as Config;
  const g = canonicalGames;
  const season = (await db.select({ s: max(g.season) }).from(g)).at(0)?.s ?? 0;
  const ahead = await db
    .select({ w: g.week })
    .from(g)
    .where(and(eq(g.season, season), gt(g.kickoffAt, new Date(asOf))));
  const ex = await exposureInputs(db, type, asOf);
  const t = tradeCalls;
  const recent = await db
    .select()
    .from(t)
    .where(
      and(eq(t.call, "Actionable"), gte(t.asOf, new Date(asOf - cfg.activityLookbackWeeks * WEEK))),
    );
  const facts = recent.map((r) => r.facts as Facts);
  const equity = Number(dd.days.at(-1)?.endEquity ?? 0n) / 1e6;
  const limits = limitsAt(asOf);
  const v = settingsAt(readSettings().versions, asOf);
  const input = {
    equity,
    peakEquity: dd.current.pct < 0 ? equity / (1 + dd.current.pct) : equity,
    floorUsd: limits.capitalFloorUsd,
    weeks: new Set(ahead.map((x) => x.w)).size,
    positions: ex.positions
      .filter((p) => !p.pending)
      .map((p) => {
        const h = ex.pHome.get(p.gameId);
        return {
          stake: p.cost,
          contracts: p.contracts,
          p: h === undefined ? p.cost / p.contracts : p.paysOnHome ? h : 1 - h,
        };
      }),
    activity: {
      perWeek: recent.length / cfg.activityLookbackWeeks,
      mid: mean(
        facts.flatMap((f) => (f.gap.marketMid === null ? [] : [f.gap.marketMid])),
        0.5,
      ),
      costPerContract: mean(
        facts.flatMap((f) =>
          f.price.effective === null || f.gap.marketMid === null
            ? []
            : [f.price.effective - f.gap.marketMid],
        ),
        0.01,
      ),
      believedP: mean(
        facts.flatMap((f) => (f.gap.payoutProbability === null ? [] : [f.gap.payoutProbability])),
        0.5,
      ),
    },
    maxPctPerPosition: limits.maxPctPerPosition,
    sameWeekRho: Math.max(modelAt(readModels(), asOf)?.estimates.same_week.rho ?? 0, 0),
    responses: limits.drawdownResponses,
    highCostMultiplier: cfg.highCostMultiplier,
    simulations: cfg.simulations,
    seed: cfg.seed,
    levels: cfg.levels,
  };
  return {
    assumptions: {
      ...input,
      kellyFractionInForce: v?.settings.kellyFraction ?? null,
      recentActionableCalls: recent.length,
      lookbackWeeks: cfg.activityLookbackWeeks,
    },
    table: equity > 0 ? forwardTable(input, cfg.kellyFractions) : [],
    note: equity > 0 ? null : "no equity: there is nothing to simulate",
  };
}
