/* eslint-disable @typescript-eslint/require-await -- in-memory doubles of async interfaces */
/**
 * In-memory doubles for the seeder capital engine's tests. The store keeps
 * the database's rule that matters most: at most one live seed commitment
 * per market (the partial unique index), checked atomically.
 */
import type { LeaseStore } from "../job-lease.ts";
import type { BalanceReads, CapitalAlert, EngineConfig, EngineDeps } from "./engine.ts";
import { DEFAULT_POLICY } from "./engine.ts";
import { DEFAULT_PRIORITY } from "./policy.ts";
import type {
  CapitalStore,
  CommitmentKind,
  CommitmentRow,
  CommitmentStatus,
  ControlRow,
} from "./store.ts";

export const SEEDER = "0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba" as const;
export const USDC = 1_000_000n;

interface Row extends CommitmentRow {
  chainId: number;
  returnedRaw: bigint | null;
  gasCostWei: bigint | null;
  committedAt: Date | null;
  reclaimedAt: Date | null;
  error: string | null;
  scope?: string;
}

export function memoryStore(clock: () => Date) {
  const rows: Row[] = [];
  const controls = new Map<number, ControlRow>();
  const funded = new Set<string>();
  const snapshots: Record<string, unknown>[] = [];
  let seq = 0;
  const live = (s: CommitmentStatus) => s === "reserved" || s === "committed" || s === "unverified";
  const store: CapitalStore = {
    async totals(chainId, now, staleMs, scope) {
      const mine = rows.filter(
        (r) => r.chainId === chainId && (scope === undefined || (r.scope ?? "standard") === scope),
      );
      const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      let reserved = 0n;
      let committed = 0n;
      let today = 0n;
      const active = new Set<string>();
      let stale = 0;
      for (const r of mine) {
        if (r.status === "reserved" || r.status === "unverified") reserved += r.reservedRaw;
        if (r.status === "committed") committed += r.spentRaw ?? r.reservedRaw;
        if (live(r.status)) active.add(r.marketId);
        if (r.status !== "failed" && r.reservedAt.getTime() >= dayStart)
          today += r.spentRaw ?? r.reservedRaw;
        if (
          (r.status === "reserved" || r.status === "unverified") &&
          now.getTime() - r.reservedAt.getTime() > staleMs
        )
          stale += 1;
      }
      return {
        reservedRaw: reserved,
        exposureRaw: reserved + committed,
        activeMarkets: active.size,
        deployedTodayRaw: today,
        staleReservations: stale,
      };
    },
    async control(chainId) {
      return controls.get(chainId) ?? null;
    },
    async setControl(chainId, patch) {
      const cur = controls.get(chainId) ?? {
        paused: false,
        reason: null,
        gasStationCooldownUntil: null,
      };
      controls.set(chainId, {
        paused: patch.paused ?? cur.paused,
        reason: patch.reason === undefined ? cur.reason : patch.reason,
        gasStationCooldownUntil:
          patch.gasStationCooldownUntil === undefined
            ? cur.gasStationCooldownUntil
            : patch.gasStationCooldownUntil,
      });
    },
    async reserve(r) {
      const marketId = r.marketId.toLowerCase();
      if (
        r.kind === "seed" &&
        rows.some(
          (x) =>
            x.chainId === r.chainId &&
            x.marketId === marketId &&
            x.kind === "seed" &&
            live(x.status),
        )
      ) {
        return null;
      }
      seq += 1;
      const id = `c${String(seq)}`;
      rows.push({
        id,
        chainId: r.chainId,
        marketId,
        scope: r.scope ?? "standard",
        poolId: r.poolId,
        kind: r.kind,
        status: "reserved",
        reservedRaw: r.reservedRaw,
        spentRaw: null,
        returnedRaw: null,
        gasCostWei: null,
        txHashes: [],
        reservedAt: clock(),
        committedAt: null,
        reclaimedAt: null,
        error: null,
      });
      return id;
    },
    async update(id, patch) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new Error(`no commitment ${id}`);
      if (patch.status !== undefined) {
        r.status = patch.status;
        if (patch.status === "committed") r.committedAt = clock();
        if (patch.status === "reclaimed") r.reclaimedAt = clock();
      }
      if (patch.spentRaw !== undefined) r.spentRaw = patch.spentRaw;
      if (patch.returnedRaw !== undefined) r.returnedRaw = patch.returnedRaw;
      if (patch.gasCostWei !== undefined) r.gasCostWei = patch.gasCostWei;
      if (patch.txHashes !== undefined) r.txHashes = patch.txHashes;
      if (patch.error !== undefined) r.error = patch.error;
      if (patch.poolId !== undefined) r.poolId = patch.poolId;
    },
    async live(chainId) {
      return rows.filter((r) => r.chainId === chainId && live(r.status)).map((r) => ({ ...r }));
    },
    async committedSeeds(chainId, ids) {
      const set = new Set(ids.map((i) => i.toLowerCase()));
      return rows.filter(
        (r) =>
          r.chainId === chainId &&
          r.kind === "seed" &&
          r.status === "committed" &&
          set.has(r.marketId),
      );
    },
    async markFunded(chainId, marketId) {
      funded.add(`${String(chainId)}:${marketId.toLowerCase()}`);
    },
    async isFunded(chainId, marketId) {
      return funded.has(`${String(chainId)}:${marketId.toLowerCase()}`);
    },
    async snapshot(row) {
      snapshots.push(row);
    },
    async lastSnapshot(chainId) {
      const s = [...snapshots].reverse().find((x) => x["chainId"] === chainId);
      if (!s) return null;
      const b = s["balanceRaw"];
      return {
        balanceRaw: typeof b === "string" ? BigInt(b) : null,
        takenAt: (s["takenAt"] as Date | undefined) ?? clock(),
      };
    },
    async flowsSince() {
      return 0n;
    },
  };
  return { store, rows, controls, funded, snapshots };
}

export function memoryLease(): LeaseStore & { holders: Map<string, string> } {
  const holders = new Map<string, string>();
  return {
    holders,
    async acquire(name, holder) {
      const cur = holders.get(name);
      if (cur && cur !== holder) return false;
      holders.set(name, holder);
      return true;
    },
    async release(name, holder) {
      if (holders.get(name) === holder) holders.delete(name);
    },
    async renew(name, holder) {
      return holders.get(name) === holder;
    },
  };
}

/** A chain whose seeder balance the test moves; both USDC views agree
 *  unless `disagree` is set. */
export function fakeChain(clock: () => Date, start: bigint) {
  const chain = {
    balance: start,
    disagree: false,
    failReads: false,
    blockAgeSeconds: 1,
    fundedPools: new Set<string>(),
  };
  const reads: BalanceReads = {
    async blockNumber() {
      if (chain.failReads) throw new Error("RPC timeout");
      return 100n;
    },
    async blockTimestamp() {
      return BigInt(Math.floor(clock().getTime() / 1000) - chain.blockAgeSeconds);
    },
    async erc20Balance() {
      return chain.balance;
    },
    async nativeBalance() {
      const native = chain.balance * 1_000_000_000_000n;
      return chain.disagree ? native + 5_000_000_000_000_000_000n : native;
    },
  };
  return { chain, reads };
}

export function testConfig(over: Partial<EngineConfig> = {}): EngineConfig {
  return {
    live: true,
    envPaused: false,
    policy: { ...DEFAULT_POLICY },
    priority: DEFAULT_PRIORITY,
    gasCooldownMs: 60 * 60_000,
    staleMs: 15 * 60_000,
    unverifiedBlockMs: 2 * 3_600_000,
    maxBlockAgeSeconds: 120,
    lowBalanceAlertRaw: 25n * USDC,
    ...over,
  };
}

export function harness(opts: { balance?: bigint; config?: Partial<EngineConfig> } = {}) {
  let now = new Date("2026-12-20T15:00:00Z");
  const clock = () => now;
  const mem = memoryStore(clock);
  const lease = memoryLease();
  const { chain, reads } = fakeChain(clock, opts.balance ?? 500n * USDC);
  const alerts: CapitalAlert[] = [];
  const deps: EngineDeps = {
    store: mem.store,
    lease,
    balances: reads,
    poolFunded: async (poolId) => chain.fundedPools.has(poolId),
    config: testConfig(opts.config),
    now: clock,
    alert: (_c, a) => alerts.push(a),
  };
  return {
    deps,
    mem,
    lease,
    chain,
    alerts,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
  };
}

export type { CommitmentKind };
