/**
 * Seeder capital engine (D-189) — the database half. Reservations are rows
 * written before any transaction; the partial unique index on live seed
 * commitments makes a second reservation for the same market fail at the
 * database, whichever job tries it.
 */
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import type { CapitalScope } from "./policy.ts";
import { markets } from "../../db/schema/markets.ts";
import {
  seederCapitalCommitments as commitments,
  seederCapitalControls as controls,
  seederCapitalSnapshots as snapshots,
} from "../../db/schema/seeder-capital.ts";

export type CommitmentKind = "seed" | "topup" | "reband";
export type CommitmentStatus = "reserved" | "committed" | "failed" | "unverified" | "reclaimed";

/** Statuses whose capital is still out of the seeder's free balance. */
export const LIVE_STATUSES: readonly CommitmentStatus[] = ["reserved", "committed", "unverified"];
/** Statuses whose capital may not have reached the chain yet. */
export const IN_FLIGHT_STATUSES: readonly CommitmentStatus[] = ["reserved", "unverified"];

export interface CapitalTotals {
  reservedRaw: bigint;
  exposureRaw: bigint;
  activeMarkets: number;
  deployedTodayRaw: bigint;
  /** Reservations older than the stale age, still not resolved. */
  staleReservations: number;
}

export interface ControlRow {
  paused: boolean;
  reason: string | null;
  gasStationCooldownUntil: Date | null;
}

export interface CommitmentRow {
  id: string;
  marketId: string;
  poolId: string | null;
  kind: CommitmentKind;
  status: CommitmentStatus;
  reservedRaw: bigint;
  spentRaw: bigint | null;
  txHashes: string[];
  reservedAt: Date;
  /** USDC returned so far by reclaiming (review F-12: a reclaim can land in
   *  parts). */
  returnedRaw?: bigint | null;
}

/** What the engine needs from storage; `drizzleCapitalStore` is the real
 *  one, tests pass an in-memory fake with the same semantics. */
export interface CapitalStore {
  /** Review F-10: with `scope`, only that allocation's commitments. */
  totals(chainId: number, now: Date, staleMs: number, scope?: CapitalScope): Promise<CapitalTotals>;
  control(chainId: number): Promise<ControlRow | null>;
  setControl(chainId: number, patch: Partial<ControlRow> & { setBy: string }): Promise<void>;
  /** Insert a reservation; false when a live seed commitment for this
   *  market already exists (the unique index refused it). */
  reserve(r: {
    chainId: number;
    marketId: string;
    kind: CommitmentKind;
    runId: string;
    leagueId: string | null;
    poolId: string | null;
    reservedRaw: bigint;
    scope?: CapitalScope;
  }): Promise<string | null>;
  update(
    id: string,
    patch: {
      status?: CommitmentStatus;
      spentRaw?: bigint;
      returnedRaw?: bigint;
      gasCostWei?: bigint;
      txHashes?: string[];
      error?: string | null;
      poolId?: string;
    },
  ): Promise<void>;
  /** Live commitments: reconciliation and reclaim read these. */
  live(chainId: number): Promise<CommitmentRow[]>;
  /** Committed seed commitments for these markets (for reclaim). */
  committedSeeds(chainId: number, marketIds: readonly string[]): Promise<CommitmentRow[]>;
  markFunded(chainId: number, marketId: string, at: Date): Promise<void>;
  isFunded(chainId: number, marketId: string): Promise<boolean>;
  snapshot(row: typeof snapshots.$inferInsert): Promise<void>;
  lastSnapshot(chainId: number): Promise<{ balanceRaw: bigint | null; takenAt: Date } | null>;
  /** Net recorded flows (−spent +returned) since `since`. */
  flowsSince(chainId: number, since: Date): Promise<bigint>;
}

const big = (v: string | null | undefined): bigint => (v == null ? 0n : BigInt(v));

export function drizzleCapitalStore(db: DB): CapitalStore {
  return {
    async totals(chainId, now, staleMs, scope) {
      const dayStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const staleBefore = new Date(now.getTime() - staleMs);
      const rows = await db
        .select({
          reserved: sql<string>`coalesce(sum(${commitments.reservedRaw}) filter (where ${commitments.status} in ('reserved','unverified')), 0)`,
          committedOut: sql<string>`coalesce(sum(coalesce(${commitments.spentRaw}, ${commitments.reservedRaw})) filter (where ${commitments.status} = 'committed'), 0)`,
          active: sql<string>`count(distinct ${commitments.marketId}) filter (where ${commitments.status} in ('reserved','committed','unverified'))`,
          today: sql<string>`coalesce(sum(coalesce(${commitments.spentRaw}, ${commitments.reservedRaw})) filter (where ${commitments.status} in ('reserved','committed','unverified','reclaimed') and ${commitments.reservedAt} >= ${dayStart}), 0)`,
          stale: sql<string>`count(*) filter (where ${commitments.status} in ('reserved','unverified') and ${commitments.reservedAt} < ${staleBefore})`,
        })
        .from(commitments)
        .where(
          scope === undefined
            ? eq(commitments.chainId, chainId)
            : and(eq(commitments.chainId, chainId), eq(commitments.scope, scope)),
        );
      const r = rows.at(0);
      const reservedRaw = big(r?.reserved);
      return {
        reservedRaw,
        exposureRaw: reservedRaw + big(r?.committedOut),
        activeMarkets: Number(r?.active ?? 0),
        deployedTodayRaw: big(r?.today),
        staleReservations: Number(r?.stale ?? 0),
      };
    },
    async control(chainId) {
      const rows = await db.select().from(controls).where(eq(controls.chainId, chainId)).limit(1);
      const r = rows.at(0);
      return r
        ? { paused: r.paused, reason: r.reason, gasStationCooldownUntil: r.gasStationCooldownUntil }
        : null;
    },
    async setControl(chainId, patch) {
      const set = {
        ...(patch.paused === undefined ? {} : { paused: patch.paused }),
        ...(patch.reason === undefined ? {} : { reason: patch.reason }),
        ...(patch.gasStationCooldownUntil === undefined
          ? {}
          : { gasStationCooldownUntil: patch.gasStationCooldownUntil }),
        setBy: patch.setBy,
        setAt: new Date(),
      };
      await db
        .insert(controls)
        .values({ chainId, ...set })
        .onConflictDoUpdate({ target: controls.chainId, set });
    },
    async reserve(r) {
      const rows = await db
        .insert(commitments)
        .values({
          chainId: r.chainId,
          marketId: r.marketId.toLowerCase(),
          kind: r.kind,
          status: "reserved",
          runId: r.runId,
          leagueId: r.leagueId,
          poolId: r.poolId,
          reservedRaw: r.reservedRaw.toString(),
          scope: r.scope ?? "standard",
        })
        .onConflictDoNothing()
        .returning({ id: commitments.id });
      return rows.at(0)?.id ?? null;
    },
    async update(id, patch) {
      await db
        .update(commitments)
        .set({
          ...(patch.status === undefined ? {} : { status: patch.status }),
          ...(patch.status === "committed" ? { committedAt: new Date() } : {}),
          ...(patch.status === "reclaimed" ? { reclaimedAt: new Date() } : {}),
          ...(patch.spentRaw === undefined ? {} : { spentRaw: patch.spentRaw.toString() }),
          ...(patch.returnedRaw === undefined ? {} : { returnedRaw: patch.returnedRaw.toString() }),
          ...(patch.gasCostWei === undefined ? {} : { gasCostWei: patch.gasCostWei.toString() }),
          ...(patch.txHashes === undefined ? {} : { txHashes: patch.txHashes }),
          ...(patch.error === undefined ? {} : { error: patch.error }),
          ...(patch.poolId === undefined ? {} : { poolId: patch.poolId }),
          updatedAt: new Date(),
        })
        .where(eq(commitments.id, id));
    },
    async live(chainId) {
      const rows = await db
        .select()
        .from(commitments)
        .where(
          and(eq(commitments.chainId, chainId), inArray(commitments.status, [...LIVE_STATUSES])),
        );
      return rows.map(toRow);
    },
    async committedSeeds(chainId, marketIds) {
      if (marketIds.length === 0) return [];
      const rows = await db
        .select()
        .from(commitments)
        .where(
          and(
            eq(commitments.chainId, chainId),
            eq(commitments.kind, "seed"),
            eq(commitments.status, "committed"),
            inArray(
              commitments.marketId,
              marketIds.map((m) => m.toLowerCase()),
            ),
          ),
        );
      return rows.map(toRow);
    },
    async markFunded(chainId, marketId, at) {
      await db
        .update(markets)
        .set({ fundedAt: at, updatedAt: at })
        .where(
          and(
            eq(markets.chainId, chainId),
            sql`lower(${markets.marketId}) = ${marketId.toLowerCase()}`,
            isNull(markets.fundedAt),
          ),
        );
    },
    async isFunded(chainId, marketId) {
      const rows = await db
        .select({ fundedAt: markets.fundedAt })
        .from(markets)
        .where(
          and(
            eq(markets.chainId, chainId),
            sql`lower(${markets.marketId}) = ${marketId.toLowerCase()}`,
          ),
        )
        .limit(1);
      return rows.at(0)?.fundedAt != null;
    },
    async snapshot(row) {
      await db.insert(snapshots).values(row);
    },
    async lastSnapshot(chainId) {
      const rows = await db
        .select({ balanceRaw: snapshots.balanceRaw, takenAt: snapshots.takenAt })
        .from(snapshots)
        .where(eq(snapshots.chainId, chainId))
        .orderBy(sql`${snapshots.takenAt} desc`)
        .limit(1);
      const r = rows.at(0);
      return r
        ? { balanceRaw: r.balanceRaw == null ? null : BigInt(r.balanceRaw), takenAt: r.takenAt }
        : null;
    },
    async flowsSince(chainId, since) {
      const rows = await db
        .select({
          spent: sql<string>`coalesce(sum(${commitments.spentRaw}) filter (where ${commitments.committedAt} >= ${since}), 0)`,
          returned: sql<string>`coalesce(sum(${commitments.returnedRaw}) filter (where ${commitments.reclaimedAt} >= ${since}), 0)`,
        })
        .from(commitments)
        .where(and(eq(commitments.chainId, chainId), gte(commitments.updatedAt, since)));
      const r = rows.at(0);
      return big(r?.returned) - big(r?.spent);
    },
  };
}

function toRow(r: typeof commitments.$inferSelect): CommitmentRow {
  return {
    id: r.id,
    marketId: r.marketId,
    poolId: r.poolId,
    kind: r.kind as CommitmentKind,
    status: r.status as CommitmentStatus,
    reservedRaw: BigInt(r.reservedRaw),
    spentRaw: r.spentRaw == null ? null : BigInt(r.spentRaw),
    txHashes: r.txHashes,
    reservedAt: r.reservedAt,
    returnedRaw: r.returnedRaw == null ? null : BigInt(r.returnedRaw),
  };
}
