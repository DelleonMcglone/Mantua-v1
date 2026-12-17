/**
 * Seeder capital engine (D-189) — the ops alerts served at
 * /api/ops/alerts, from the latest pass snapshot and the open commitments.
 * Pure over its inputs (`capitalAlertsFrom`); `seederCapitalAlerts` reads
 * them. The engine also logs each alert as it happens (engine.ts); these
 * are the standing conditions a human should see on the alerts page.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  seederCapitalCommitments,
  seederCapitalControls,
  seederCapitalSnapshots,
} from "../../db/schema/seeder-capital.ts";
import { env } from "../../env.ts";
import type { Alert } from "../alerts.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { engineConfigFromEnv, type EngineConfig } from "./engine.ts";
import { fmt } from "./policy.ts";

const RUNBOOK = "docs/security/key-separation-threat-model.md#8-seeder-capital-engine-d-189";
/** A snapshot older than this means no pass has run: nothing to judge. */
const SNAPSHOT_MAX_AGE_MS = 6 * 3_600_000;

export interface CapitalAlertInput {
  snapshot: { takenAt: Date; balanceRaw: bigint | null; blocked: string | null } | null;
  unverified: number;
  paused: { reason: string | null } | null;
  gasCooldownUntil: Date | null;
  config: Pick<EngineConfig, "live" | "lowBalanceAlertRaw" | "policy">;
  nowMs: number;
}

export function capitalAlertsFrom(i: CapitalAlertInput): Alert[] {
  const out: Alert[] = [];
  if (i.unverified > 0) {
    out.push({
      id: "seeder_commitment_unverified",
      severity: "critical",
      title: "Seeder commitments with unknown outcome",
      detail: `${String(i.unverified)} commitment(s) still unverified; capital stays counted and new funding stops after 2 h`,
      runbook: RUNBOOK,
    });
  }
  if (i.paused) {
    out.push({
      id: "seeder_paused",
      severity: "info",
      title: "Seeder capital paused",
      detail: i.paused.reason ?? "paused",
      runbook: RUNBOOK,
    });
  }
  if (i.gasCooldownUntil && i.gasCooldownUntil.getTime() > i.nowMs) {
    out.push({
      id: "seeder_gas_station_exhausted",
      severity: "critical",
      title: "Circle Gas Station refused the seeder",
      detail: `no funding until ${i.gasCooldownUntil.toISOString()}`,
      runbook: RUNBOOK,
    });
  }
  // Balance conditions matter only while the seeder is meant to run.
  if (!i.config.live || !i.snapshot) return out;
  if (i.nowMs - i.snapshot.takenAt.getTime() > SNAPSHOT_MAX_AGE_MS) return out;
  if (i.snapshot.balanceRaw === null) {
    out.push({
      id: "seeder_balance_unverified",
      severity: "critical",
      title: "Seeder balance could not be verified",
      detail: `last pass ${i.snapshot.takenAt.toISOString()} refused all funding`,
      runbook: RUNBOOK,
    });
  } else if (i.snapshot.balanceRaw < i.config.lowBalanceAlertRaw) {
    out.push({
      id: "seeder_balance_low",
      severity: i.snapshot.balanceRaw <= i.config.policy.minReserveRaw ? "critical" : "warn",
      title: "Seeder balance low",
      detail: `${fmt(i.snapshot.balanceRaw)} (alert below ${fmt(i.config.lowBalanceAlertRaw)})`,
      runbook: RUNBOOK,
    });
  }
  return out;
}

export async function seederCapitalAlerts(db: DB, nowMs = Date.now()): Promise<Alert[]> {
  const chainId = ARC_CHAIN_ID;
  const [snap, unverified, control] = await Promise.all([
    db
      .select({
        takenAt: seederCapitalSnapshots.takenAt,
        balanceRaw: seederCapitalSnapshots.balanceRaw,
        blocked: seederCapitalSnapshots.blocked,
      })
      .from(seederCapitalSnapshots)
      .where(eq(seederCapitalSnapshots.chainId, chainId))
      .orderBy(desc(seederCapitalSnapshots.takenAt))
      .limit(1),
    db
      .select({ id: seederCapitalCommitments.id })
      .from(seederCapitalCommitments)
      .where(
        and(
          eq(seederCapitalCommitments.chainId, chainId),
          inArray(seederCapitalCommitments.status, ["unverified"]),
        ),
      ),
    db
      .select()
      .from(seederCapitalControls)
      .where(eq(seederCapitalControls.chainId, chainId))
      .limit(1),
  ]);
  const s = snap.at(0);
  const c = control.at(0);
  const config = engineConfigFromEnv(env as unknown as Record<string, string | undefined>);
  return capitalAlertsFrom({
    snapshot: s
      ? {
          takenAt: s.takenAt,
          balanceRaw: s.balanceRaw == null ? null : BigInt(s.balanceRaw),
          blocked: s.blocked,
        }
      : null,
    unverified: unverified.length,
    paused: c?.paused
      ? { reason: c.reason }
      : config.envPaused
        ? { reason: "SEEDER_CAPITAL_PAUSED=1" }
        : null,
    gasCooldownUntil: c?.gasStationCooldownUntil ?? null,
    config,
    nowMs,
  });
}
