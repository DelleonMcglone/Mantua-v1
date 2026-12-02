/**
 * Task 024 — storing exposure snapshots and reading their alerts. A
 * snapshot is the daily one, or the pre-kickoff one of an NFL week: taken
 * once, on the first run inside the 24 hours before the week's first
 * kickoff. The operator's alerts are those of the latest snapshot of
 * each account type. Insert-only; nothing is ordered or rebalanced.
 */

import { and, asc, desc, eq, gt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { exposureSnapshots } from "../../db/schema/exposure-snapshots.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { Alert } from "../alerts.ts";
import type { AccountType } from "../ledger/types.ts";
import type { getExposure } from "./get-exposure.ts";
import type { ExposureAlert } from "./monitor.ts";

type Exposure = Awaited<ReturnType<typeof getExposure>>;
const DAY = 86_400_000;

/**
 * The NFL week whose first kickoff is within the next 24 hours and has no pre-kickoff snapshot yet, or null.
 * @param db the Drizzle client
 * @param type paper or live
 * @param now unix ms
 */
export async function preKickoffWeek(
  db: DB,
  type: AccountType,
  now: number,
): Promise<string | null> {
  const g = canonicalGames;
  const next = (
    await db
      .select()
      .from(g)
      .where(gt(g.kickoffAt, new Date(now)))
      .orderBy(asc(g.kickoffAt))
      .limit(1)
  ).at(0);
  if (!next || next.kickoffAt.getTime() - now > DAY) return null;
  const week = `${String(next.season)} week ${String(next.week)}`;
  const s = exposureSnapshots;
  const taken = await db
    .select({ id: s.id })
    .from(s)
    .where(and(eq(s.accountType, type), eq(s.kind, "pre_kickoff"), eq(s.week, week)))
    .limit(1);
  return taken.length > 0 ? null : week;
}

/** Store a snapshot. @param kind daily, or pre_kickoff with its week */
export async function storeSnapshot(
  db: DB,
  e: Exposure,
  kind: "daily" | "pre_kickoff",
  week: string | null,
): Promise<void> {
  await db.insert(exposureSnapshots).values({
    at: new Date(e.asOf),
    accountType: e.accountType,
    kind,
    week,
    correlationModel: String(e.correlationModel),
    summary: {
      capital: e.capital,
      concentration: e.concentration,
      weeklyBudget: e.weeklyBudget,
      limits: e.limits.use.filter((l) => l.status !== "ok"),
      byGameOutcome: e.exposure.byGameOutcome,
    },
    alerts: e.alerts,
  });
}

/** The operator's alerts: those of the latest snapshot of each account type. */
export async function exposureAlerts(db: DB): Promise<Alert[]> {
  const out: Alert[] = [];
  for (const type of ["paper", "live"] as const) {
    const s = exposureSnapshots;
    const last = (
      await db.select().from(s).where(eq(s.accountType, type)).orderBy(desc(s.id)).limit(1)
    ).at(0);
    for (const a of (last?.alerts ?? []) as ExposureAlert[])
      out.push({
        id: a.id,
        severity: a.severity,
        title: `${type.toUpperCase()}: ${a.title}`,
        detail: `${a.detail} Positions: ${a.contracts.map((c) => c.slice(0, 12)).join(", ") || "none"}.`,
        runbook: "docs/tasks/024-exposure-correlation.md",
      });
  }
  return out;
}
