/**
 * Task 026 — storing `risk_status` and reading the policy's alerts from
 * the latest two snapshots of each account type. Insert-only.
 */

import { desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { riskStatusSnapshots } from "../../db/schema/risk-status-snapshots.ts";
import type { Alert } from "../alerts.ts";
import { riskAlertsOf } from "./alerts.ts";
import type { RiskStatus } from "./status.ts";

/** @param db the Drizzle client @param type paper or live @param at unix ms @param s the status */
export async function storeRiskStatus(
  db: DB,
  type: string,
  at: number,
  s: RiskStatus,
): Promise<void> {
  // the status alone, without the drawdown history a reader may attach to it
  const { policyVersion, accounts, limits, warnings, breaches, drawdown, capitalFloor, responses } =
    s;
  const status = {
    policyVersion,
    accounts,
    limits,
    warnings,
    breaches,
    drawdown,
    capitalFloor,
    responses,
  };
  await db
    .insert(riskStatusSnapshots)
    .values({ at: new Date(at), accountType: type, policyVersion, status });
}

/** The alerts of the latest snapshot of each account type, against the one before it. */
export async function riskAlerts(db: DB): Promise<Alert[]> {
  const out: Alert[] = [];
  for (const type of ["paper", "live"] as const) {
    const t = riskStatusSnapshots;
    const rows = await db
      .select()
      .from(t)
      .where(eq(t.accountType, type))
      .orderBy(desc(t.id))
      .limit(2);
    const [now, prev] = [rows.at(0), rows.at(1)];
    if (now)
      out.push(
        ...riskAlertsOf(type, prev ? (prev.status as RiskStatus) : null, now.status as RiskStatus),
      );
  }
  return out;
}
