/**
 * Task 026 — the parts of the weekly and season reports beyond the daily
 * one. Weekly: Task 025's attribution and skill against luck, the
 * pre-kickoff exposure snapshot of the week (Task 024), the week's calls
 * (Task 020), the limit events recorded and the forward drawdown risk.
 * Season: the drawdowns over the policy's threshold with what drove each
 * (Task 025's parts), and the policy's versions and refused changes.
 * Read-only.
 */

import { and, desc, eq, gt, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { exposureSnapshots } from "../../db/schema/exposure-snapshots.ts";
import { riskStatusSnapshots } from "../../db/schema/risk-status-snapshots.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import { attributeAt } from "../attribution/attribute-read.ts";
import { attributionSettingsAt } from "../attribution/settings.ts";
import { tradesIn } from "../attribution/trades-read.ts";
import type { AccountType } from "../ledger/types.ts";
import type { Period } from "../pnl/periods.ts";
import { drivers } from "./drawdown-attr.ts";
import { forwardAt } from "./forward-read.ts";
import { limitsAt, readPolicy } from "./policy.ts";
import type { drawdownsAt } from "./series-read.ts";
import type { RiskStatus } from "./status.ts";

export type ReportKind = "daily" | "weekly" | "season";
export const PERIOD = { daily: "day", weekly: "nfl_week", season: "season" } as const;

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param kind daily, weekly or season
 * @param p the report's period
 * @param dd the account type's drawdown history
 */
export async function extrasFor(
  db: DB,
  type: AccountType,
  kind: ReportKind,
  asOf: number,
  now: number,
  p: Period,
  dd: Awaited<ReturnType<typeof drawdownsAt>>,
) {
  const weekly =
    kind === "daily"
      ? null
      : {
          attribution: await attributeAt(db, PERIOD[kind], type, null, asOf, now),
          preKickoff:
            (
              await db
                .select()
                .from(exposureSnapshots)
                .where(
                  and(
                    eq(exposureSnapshots.accountType, type),
                    eq(exposureSnapshots.kind, "pre_kickoff"),
                    gt(exposureSnapshots.at, new Date(p.start)),
                    lte(exposureSnapshots.at, new Date(p.end)),
                  ),
                )
                .orderBy(desc(exposureSnapshots.id))
                .limit(1)
            ).at(0) ?? null,
          calls: (
            await db
              .select({ call: tradeCalls.call })
              .from(tradeCalls)
              .where(
                and(gt(tradeCalls.asOf, new Date(p.start)), lte(tradeCalls.asOf, new Date(p.end))),
              )
          ).reduce<Record<string, number>>(
            (m, c) => ({ ...m, [c.call]: (m[c.call] ?? 0) + 1 }),
            {},
          ),
          limitEvents: (
            await db
              .select()
              .from(riskStatusSnapshots)
              .where(
                and(
                  eq(riskStatusSnapshots.accountType, type),
                  gt(riskStatusSnapshots.at, new Date(p.start)),
                  lte(riskStatusSnapshots.at, new Date(p.end)),
                ),
              )
          ).flatMap((s) =>
            (s.status as RiskStatus).breaches.map((b) => ({
              at: s.at.getTime(),
              limit: b.limit,
              scope: b.scope,
            })),
          ),
          forward: await forwardAt(db, type, asOf, dd),
        };
  const threshold = limitsAt(asOf).drawdownListThreshold;
  const trades = kind === "season" ? (await tradesIn(db, type, 0, asOf, now)).trades : [];
  const tol = attributionSettingsAt(asOf).executionTolerance;
  const season =
    kind !== "season"
      ? null
      : {
          drawdowns: dd.episodes
            .filter((e) => -e.depthPct >= threshold)
            .map((e) => ({ episode: e, drivers: drivers(e, trades, "signal", tol) })),
          policy: (() => {
            const pol = readPolicy();
            return {
              versions: pol.versions.map((v) => ({
                version: v.version,
                effectiveFrom: v.effectiveFrom,
                setBy: v.setBy,
                note: v.note,
              })),
              refused: pol.refused,
            };
          })(),
        };
  return { weekly, season };
}
