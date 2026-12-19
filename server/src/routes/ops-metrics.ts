import { Router, type Request, type Response } from "express";
import {
  DB_BACKUP_HEARTBEAT,
  HALT_WATCHDOG_HEARTBEAT,
  readHeartbeat,
} from "../lib/ops/heartbeat.ts";
import { env } from "../env.ts";
import { seederCapitalAlerts } from "../lib/seeder-capital/alerts.ts";
import { operatorRecoveryAlerts } from "../lib/sports/operator-recovery-alerts.ts";
import { slotAlerts } from "../lib/lifecycle/slot-alert.ts";
import { contractSpecAlerts, type SpecAlertInput } from "../lib/contract-spec/alerts.ts";
import { feeScheduleAlerts } from "../lib/costs/monitor.ts";
import { feeVersionsAwaitingReview } from "../lib/costs/store.ts";
import { exposureAlerts } from "../lib/exposure/snapshots.ts";
import { riskAlerts } from "../lib/risk/snapshots.ts";
import { reconciliationAlerts } from "../lib/ledger/reconcile-alerts.ts";
import { pnlAlerts } from "../lib/pnl/store.ts";
import { waitAlerts } from "../lib/trade-quality/wait-alerts.ts";
import { readSpecAlertInput } from "../lib/contract-spec/alerts-read.ts";
import { productionSlotReader } from "../lib/lifecycle/slot-db.ts";
import { SLOT, type Serving } from "../lib/lifecycle/slot-read.ts";
import { sql } from "drizzle-orm";
import { db, dbPoolSnapshot } from "../db/client.ts";
import {
  evaluateAlerts,
  type Alert,
  type AlertInput,
  type FrozenNotFinalRow,
} from "../lib/alerts.ts";
import { counters, latency, LATENCY_BUDGETS_MS, CONFIRMATION_BUDGET_MS } from "../lib/metrics.ts";
import type { PlatformStatus } from "../lib/platform-status.ts";
import { rpcHealthSnapshot } from "../lib/rpc-client.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import { readFrozenNotFinal } from "../lib/sports/store.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { liveStreamConnections, MAX_CONNECTIONS } from "./live-stream.ts";
import { platformStatusReader } from "./platform-status.ts";

/**
 * Phase 7 / R-010 — the operator's metrics and alerts reads. Guarded like
 * the crons (Bearer CRON_SECRET). Everything latency/counter-shaped is
 * per lambda instance — the response says so — and the alert evaluator
 * is the one paging policy (docs/ops/monitoring.md).
 */

export interface OpsDeps {
  readStatus: () => Promise<PlatformStatus>;
  readFrozenNotFinal: () => Promise<readonly FrozenNotFinalRow[]>;
  latencySnapshot: () => ReturnType<typeof latency.snapshot>;
  counterSnapshot: () => Record<string, number>;
  streamConnections: () => number;
  /** Resolves when the database answers `select 1`; rejects otherwise. */
  pingDatabase: () => Promise<void>;
  /** Task 010 — what the NFL win-probability slot serves. Optional: tests omit it. */
  productionSlot?: () => Promise<Serving>;
  /** Task 013 — open spec reviews and flagged settlements. Optional: tests omit it. */
  contractSpec?: () => Promise<SpecAlertInput>;
  /** Task 016: detected fee schedule versions awaiting review. */
  feeSchedules?: () => ReturnType<typeof feeVersionsAwaitingReview>;
  /** Task 020: waits that resolved in the last day. */
  tradeWaits?: () => Promise<Alert[]>;
  /** Task 022: differences found by the latest reconciliation of each live account. */
  reconciliation?: () => Promise<Alert[]>;
  /** Task 023: a P&L result that does not tie to its balance. */
  pnl?: () => Promise<Alert[]>;
  /** Task 024: limits, concentration and the weekly risk budget, from the latest exposure snapshot. */
  exposure?: () => Promise<Alert[]>;
  /** Task 026: risk policy limits, drawdown levels and responses, from the latest risk status snapshots. */
  risk?: () => Promise<Alert[]>;
  /** D-189: seeder balance, unverified commitments, pause and Gas Station cooldown. */
  seederCapital?: () => Promise<Alert[]>;
  /** Review F-17: a lock, a pending change or a moved seat on the recovery contract. */
  operatorRecovery?: () => Promise<Alert[]>;
  /** Halt watchdog dead-man's switch: the last successful run, or null. */
  haltWatchdogLastOk?: () => Promise<Date | null>;
  /** Whether funded markets are live (SEEDER_LIVE=1). */
  fundedMarketsLive?: () => boolean;
  /** The last stored database backup, or null. Present only while DB_BACKUP_MONITOR=1. */
  dbBackupLastOk?: () => Promise<Date | null>;
  now: () => number;
}

export function defaultOpsDeps(): OpsDeps {
  return {
    readStatus: platformStatusReader,
    readFrozenNotFinal: () => readFrozenNotFinal(db),
    latencySnapshot: () => latency.snapshot(),
    counterSnapshot: () => counters.snapshot(),
    streamConnections: liveStreamConnections,
    pingDatabase: async () => {
      await db.execute(sql`select 1`);
    },
    productionSlot: () => productionSlotReader(db)(),
    contractSpec: () => readSpecAlertInput(db),
    feeSchedules: () => feeVersionsAwaitingReview(db),
    tradeWaits: () => waitAlerts(db, Date.now()),
    reconciliation: () => reconciliationAlerts(db),
    pnl: () => pnlAlerts(db),
    exposure: () => exposureAlerts(db),
    risk: () => riskAlerts(db),
    seederCapital: () => seederCapitalAlerts(db),
    operatorRecovery: () => operatorRecoveryAlerts(),
    haltWatchdogLastOk: async () =>
      (await readHeartbeat(db, HALT_WATCHDOG_HEARTBEAT))?.lastOkAt ?? null,
    fundedMarketsLive: () => env.SEEDER_LIVE === "1",
    ...(env.DB_BACKUP_MONITOR === "1"
      ? {
          dbBackupLastOk: async () =>
            (await readHeartbeat(db, DB_BACKUP_HEARTBEAT))?.lastOkAt ?? null,
        }
      : {}),
    now: () => Date.now(),
  };
}

/** The platform alerts plus Task 010's slot alert, Task 013's contract-spec alerts, Task 016's fee-schedule alert and Task 020's resolved waits. */
async function allAlerts(deps: OpsDeps, input: AlertInput): Promise<Alert[]> {
  const slot = deps.productionSlot ? await deps.productionSlot().catch(() => null) : null;
  const spec = deps.contractSpec ? await deps.contractSpec().catch(() => null) : null;
  const fees = deps.feeSchedules ? await deps.feeSchedules().catch(() => null) : null;
  const waits = deps.tradeWaits ? await deps.tradeWaits().catch(() => null) : null;
  const recon = deps.reconciliation ? await deps.reconciliation().catch(() => null) : null;
  const pnl = deps.pnl ? await deps.pnl().catch(() => null) : null;
  const exposure = deps.exposure ? await deps.exposure().catch(() => null) : null;
  const risk = deps.risk ? await deps.risk().catch(() => null) : null;
  const seeder = deps.seederCapital ? await deps.seederCapital().catch(() => null) : null;
  const recovery = deps.operatorRecovery ? await deps.operatorRecovery().catch(() => null) : null;
  return [
    ...evaluateAlerts(input),
    ...(slot ? slotAlerts(slot, SLOT) : []),
    ...(spec ? contractSpecAlerts(spec) : []),
    ...(fees ? feeScheduleAlerts(fees) : []),
    ...(waits ?? []),
    ...(recon ?? []),
    ...(pnl ?? []),
    ...(exposure ?? []),
    ...(risk ?? []),
    ...(seeder ?? []),
    ...(recovery ?? []),
  ];
}

export async function buildAlertInput(deps: OpsDeps): Promise<AlertInput> {
  const [status, frozenNotFinal, database] = await Promise.all([
    deps.readStatus(),
    deps.readFrozenNotFinal().catch((): readonly FrozenNotFinalRow[] => []),
    deps.pingDatabase().then(
      () => ({ ok: true }),
      (err: unknown) => ({
        ok: false,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      }),
    ),
  ]);
  // A failed read is treated as "never ran": it pages rather than hides.
  const lastOk = deps.haltWatchdogLastOk
    ? await deps.haltWatchdogLastOk().catch(() => null)
    : undefined;
  // The same rule for the backup: a failed read is "never", so it pages.
  const backupOk = deps.dbBackupLastOk ? await deps.dbBackupLastOk().catch(() => null) : undefined;
  return {
    ...(backupOk === undefined
      ? {}
      : { dbBackup: { lastOkAgeMs: backupOk ? deps.now() - backupOk.getTime() : null } }),
    ...(lastOk === undefined
      ? {}
      : {
          haltWatchdog: {
            lastOkAgeMs: lastOk ? deps.now() - lastOk.getTime() : null,
            fundedMarketsLive: deps.fundedMarketsLive?.() ?? false,
          },
        }),
    status,
    latency: deps.latencySnapshot(),
    counters: deps.counterSnapshot(),
    frozenNotFinal,
    stream: { connections: deps.streamConnections(), max: MAX_CONNECTIONS },
    database,
  };
}

export function createOpsMetricsRouter(overrides: Partial<OpsDeps> = {}): Router {
  const deps: OpsDeps = { ...defaultOpsDeps(), ...overrides };
  const router = Router();

  router.get("/api/ops/metrics", requireCronSecret, async (_req: Request, res: Response) => {
    const input = await buildAlertInput(deps);
    const alerts: Alert[] = await allAlerts(deps, input);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      generatedAt: deps.now(),
      scope:
        "per-instance (latency, counters, stream, cache); platform-wide (status, rpc, frozenNotFinal)",
      budgets: { ...LATENCY_BUDGETS_MS, confirmation_client: CONFIRMATION_BUDGET_MS },
      latency: input.latency,
      counters: input.counters,
      stream: input.stream,
      cache: sharedCache.snapshot(),
      rpc: rpcHealthSnapshot(),
      db: dbPoolSnapshot(),
      status: input.status,
      frozenNotFinal: input.frozenNotFinal,
      alerts,
    });
  });

  router.get("/api/ops/alerts", requireCronSecret, async (_req: Request, res: Response) => {
    const input = await buildAlertInput(deps);
    const alerts = await allAlerts(deps, input);
    res.setHeader("Cache-Control", "no-store");
    res.json({ generatedAt: deps.now(), count: alerts.length, alerts });
  });

  /**
   * R-010 — the pager probe. Unauthenticated on purpose: an uptime monitor
   * (Better Stack Uptime, free tier, phone/SMS) polls it and pages on a
   * non-2xx. 200 = no critical alert open; 503 = at least one. Only alert
   * ids and counts leave the box — no titles, details or market data.
   */
  router.get("/api/ops/alerts/probe", async (_req: Request, res: Response) => {
    const alerts = evaluateAlerts(await buildAlertInput(deps));
    const critical = alerts.filter((a) => a.severity === "critical").map((a) => a.id);
    const warn = alerts.filter((a) => a.severity === "warn").length;
    res.setHeader("Cache-Control", "no-store");
    res
      .status(critical.length === 0 ? 200 : 503)
      .json({ ok: critical.length === 0, critical, warn });
  });

  return router;
}

export const opsMetricsRouter = createOpsMetricsRouter();
