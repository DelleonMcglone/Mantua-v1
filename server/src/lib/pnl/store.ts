/**
 * Task 023 — the record of P&L results, and the tie-out alert. Each
 * result is stored as it was produced, with the lot method and the mark
 * method it was computed under. The table is insert-only: when the lot
 * method is changed and history is recalculated, the earlier results
 * stay, labeled with their method. A result that does not tie out raises
 * a critical alert and is stored as not final.
 */

import { desc } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { pnlRecords } from "../../db/schema/pnl-records.ts";
import type { Alert } from "../alerts.ts";
import { num } from "./dec.ts";
import type { Period } from "./periods.ts";
import type { PeriodPnl } from "./tie-out.ts";

/**
 * @param db the Drizzle client
 * @param now when the result was produced (unix ms)
 * @param period the period it covers
 * @param p the account's P&L for it
 * @param markMethod exit or mid
 */
export async function recordPnl(
  db: DB,
  now: number,
  period: Period,
  p: PeriodPnl,
  markMethod: "exit" | "mid",
): Promise<void> {
  await db.insert(pnlRecords).values({
    producedAt: new Date(now),
    accountType: p.accountType,
    accountId: p.accountId,
    periodKind: period.kind,
    periodStart: new Date(period.start),
    periodEnd: new Date(period.end),
    lotMethod: p.method,
    markMethod,
    tiesOut: p.tieOut.ok,
    final: p.final,
    result: {
      currency: p.currency,
      realized: num(p.realized.all.total),
      voids: num(p.realized.voids.total),
      unrealizedChange: num(p.unrealizedChange.total),
      total: num(p.total),
      endEquity: num(p.endEquity),
      difference: num(p.tieOut.difference),
      events: p.tieOut.events,
    },
  });
}

/** The lot methods results have been recorded under, per account, newest first. */
export async function recordedMethods(
  db: DB,
): Promise<{ accountId: string; lotMethod: string; results: number }[]> {
  const rows = await db.select().from(pnlRecords).orderBy(desc(pnlRecords.id));
  const count = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.accountId}|${r.lotMethod}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return [...count].map(([k, results]) => {
    const [accountId = "", lotMethod = ""] = k.split("|");
    return { accountId, lotMethod, results };
  });
}

/** A critical alert for each account whose latest P&L result does not tie out. */
export async function pnlAlerts(db: DB): Promise<Alert[]> {
  const rows = await db.select().from(pnlRecords).orderBy(desc(pnlRecords.id));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.accountId)) latest.set(r.accountId, r);
  return [...latest.values()]
    .filter((r) => !r.tiesOut)
    .map((r) => {
      const x = r.result as { difference?: number; currency?: string; events?: number[] };
      return {
        id: "pnl-tie-out",
        severity: "critical" as const,
        title: `P&L does not tie to the balance of ${r.accountId} (${r.accountType})`,
        detail: `Difference ${String(x.difference ?? "?")} ${x.currency ?? ""} for the ${r.periodKind} period ending ${r.periodEnd.toISOString()}. Ledger events involved: ${(x.events ?? []).join(", ") || "none identified"}. This P&L is not final.`,
        runbook: "docs/tasks/023-realized-unrealized-pnl.md",
      };
    });
}
