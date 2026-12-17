/**
 * Seeder capital engine (D-189). Every path that commits the seeder's USDC
 * (market creation + seeding, top-up of a partly funded pool, reband)
 * goes through one `CapitalPass`:
 *
 * 1. The pass takes the `seeder-capital:<chain>` job lease, so two jobs
 *    (the daily NFL sync, the 15-minute schedule pass, a dispatch, a combo
 *    request) never commit the same balance at once. A pass that cannot
 *    take or read the lease does nothing.
 * 2. It reads the seeder's balance and verifies it: the ERC-20 and native
 *    views of Arc's USDC must agree at one recent block. Anything else is
 *    "unverified" and refuses every commitment.
 * 3. Each commitment is reserved in the database BEFORE any transaction;
 *    the unique index on live seed commitments refuses a second one for
 *    the same market.
 * 4. After the work, the balance is read again and the commitment is
 *    settled from what the chain shows: funded (pool at target), partial
 *    (capital out, pool short: not tradable, topped up later), failed
 *    (nothing spent) or unverified (outcome unknown: still counted against
 *    capital and blocking until reconciled).
 *
 * The engine never sends a transaction itself and never touches settlement
 * or wallet roles: it only decides, records and reconciles.
 */
import { randomUUID } from "node:crypto";
import type { LeaseStore } from "../job-lease.ts";
import { logger } from "../logger.ts";
import { MarketSendError } from "../sports/market-writer.ts";
import {
  afterCommitment,
  type CapitalPolicy,
  type CapitalState,
  decideAllocation,
  decideCommitment,
  type CapitalScope,
  DEFAULT_PRIORITY,
  fmt,
  type FundingCandidate,
  type FundingPlan,
  planFunding,
  prioritize,
  type PriorityConfig,
  type Refusal,
} from "./policy.ts";
import type { CapitalStore, CommitmentKind, CommitmentRow } from "./store.ts";

// ─── Configuration ─────────────────────────────────────────────────────────

/** The error's message; undefined when there is no error. */
function errText(err: unknown): string | undefined {
  if (err === undefined || err === null) return undefined;
  if (err instanceof Error) return err.message.slice(0, 500);
  if (typeof err === "string") return err.slice(0, 500);
  try {
    return JSON.stringify(err).slice(0, 500);
  } catch {
    return "unknown error";
  }
}

export interface EngineConfig {
  /** The owner's activation switch (SEEDER_LIVE=1). Off → nothing commits. */
  live: boolean;
  /** SEEDER_CAPITAL_PAUSED=1: the deploy-time emergency pause. */
  envPaused: boolean;
  policy: CapitalPolicy;
  priority: PriorityConfig;
  /** How long to stop committing after Circle's Gas Station refuses. */
  gasCooldownMs: number;
  /** A reservation older than this is a crashed pass's; reconcile it. */
  staleMs: number;
  /** An unverified commitment older than this blocks new commitments. */
  unverifiedBlockMs: number;
  /** The newest block a balance read may come from, in seconds of age. */
  maxBlockAgeSeconds: number;
  /** Below this balance a warning is raised (USDC base units). */
  lowBalanceAlertRaw: bigint;
}

const USDC = 1_000_000n;

/** A seed's worst-case spend is its two approval ceilings: the split
 *  (2 × target liquidity) and the LP's USDC leg (2 × target). The engine
 *  reserves this, so a commitment can never spend more than it reserved,
 *  and reconciliation recovers the target from it. */
export const SEED_CEILING_FACTOR = 4n;

/** Conservative defaults: small limits, so turning the seeder on with a
 *  little USDC can never empty it. Every limit is an env setting. */
export const DEFAULT_POLICY: CapitalPolicy = {
  minReserveRaw: 10n * USDC,
  maxActiveMarkets: 10,
  dailyDeployLimitRaw: 100n * USDC,
  maxExposureRaw: 200n * USDC,
  // Review F-10 (owner, 2026-12-17): game markets may use the whole global
  // limit; real combo liquidity is zero for the pilot. Simulated combos do
  // not use the seeder and are unaffected.
  allocations: {
    standard: {
      maxActiveMarkets: 10,
      dailyDeployLimitRaw: 100n * USDC,
      maxExposureRaw: 200n * USDC,
    },
    combo: { maxActiveMarkets: 0, dailyDeployLimitRaw: 0n, maxExposureRaw: 0n },
  },
};

export function engineConfigFromEnv(e: Record<string, string | undefined>): EngineConfig {
  const usdc = (name: string, fallback: bigint): bigint => {
    const v = e[name];
    if (v === undefined || v.trim() === "") return fallback;
    if (!/^\d+(\.\d{1,6})?$/.test(v.trim())) {
      throw new Error(`${name} must be a USDC amount like 100 or 2.5`);
    }
    const parts = v.trim().split(".");
    const w = parts.at(0) ?? "0";
    const f = parts.at(1) ?? "";
    return BigInt(w) * USDC + BigInt((f + "000000").slice(0, 6));
  };
  const int = (name: string, fallback: number): number => {
    const v = e[name];
    if (v === undefined || v.trim() === "") return fallback;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number`);
    return n;
  };
  let priority = DEFAULT_PRIORITY;
  const raw = e["SEEDER_PRIORITY"];
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = JSON.parse(raw) as Partial<PriorityConfig>;
    priority = { ...DEFAULT_PRIORITY, ...parsed };
  }
  return {
    live: e["SEEDER_LIVE"] === "1",
    envPaused: e["SEEDER_CAPITAL_PAUSED"] === "1",
    policy: (() => {
      const maxActiveMarkets = int("SEEDER_MAX_ACTIVE_MARKETS", DEFAULT_POLICY.maxActiveMarkets);
      const dailyDeployLimitRaw = usdc(
        "SEEDER_DAILY_DEPLOY_USDC",
        DEFAULT_POLICY.dailyDeployLimitRaw,
      );
      const maxExposureRaw = usdc("SEEDER_MAX_EXPOSURE_USDC", DEFAULT_POLICY.maxExposureRaw);
      return {
        minReserveRaw: usdc("SEEDER_MIN_RESERVE_USDC", DEFAULT_POLICY.minReserveRaw),
        maxActiveMarkets,
        dailyDeployLimitRaw,
        maxExposureRaw,
        // Review F-10: the standard allocation defaults to the global
        // limits; the combo allocation defaults to zero. Both stay inside
        // the global limits whatever they are set to.
        allocations: {
          standard: {
            maxActiveMarkets: int("SEEDER_STANDARD_MAX_ACTIVE_MARKETS", maxActiveMarkets),
            dailyDeployLimitRaw: usdc("SEEDER_STANDARD_DAILY_DEPLOY_USDC", dailyDeployLimitRaw),
            maxExposureRaw: usdc("SEEDER_STANDARD_MAX_EXPOSURE_USDC", maxExposureRaw),
          },
          combo: {
            maxActiveMarkets: int("SEEDER_COMBO_MAX_ACTIVE_MARKETS", 0),
            dailyDeployLimitRaw: usdc("SEEDER_COMBO_DAILY_DEPLOY_USDC", 0n),
            maxExposureRaw: usdc("SEEDER_COMBO_MAX_EXPOSURE_USDC", 0n),
          },
        },
      };
    })(),
    priority,
    gasCooldownMs: int("SEEDER_GAS_COOLDOWN_MINUTES", 60) * 60_000,
    staleMs: 15 * 60_000,
    unverifiedBlockMs: 2 * 3_600_000,
    maxBlockAgeSeconds: 120,
    lowBalanceAlertRaw: usdc("SEEDER_LOW_BALANCE_ALERT_USDC", 25n * USDC),
  };
}

// ─── Balance verification ──────────────────────────────────────────────────

export interface BalanceReads {
  blockNumber(): Promise<bigint>;
  blockTimestamp(block: bigint): Promise<bigint>;
  /** ERC-20 USDC (6 decimals) at `block`. */
  erc20Balance(address: `0x${string}`, block: bigint): Promise<bigint>;
  /** Native USDC (18 decimals) at `block`. */
  nativeBalance(address: `0x${string}`, block: bigint): Promise<bigint>;
}

export type BalanceCheck = { ok: true; raw: bigint; block: bigint } | { ok: false; reason: string };

/**
 * The seeder's USDC, verified: both views read at one block, the block no
 * older than `maxAgeSeconds`, and the ERC-20 view equal to the native view
 * cut to 6 decimals. Any read that throws, or any disagreement, is a
 * failure — never a default.
 */
export async function verifiedBalance(
  reads: BalanceReads,
  address: `0x${string}`,
  nowSeconds: number,
  maxAgeSeconds: number,
): Promise<BalanceCheck> {
  try {
    const block = await reads.blockNumber();
    const [ts, erc20, native] = await Promise.all([
      reads.blockTimestamp(block),
      reads.erc20Balance(address, block),
      reads.nativeBalance(address, block),
    ]);
    const age = nowSeconds - Number(ts);
    if (age > maxAgeSeconds) return { ok: false, reason: `RPC block is ${String(age)}s old` };
    if (native / 1_000_000_000_000n !== erc20) {
      return {
        ok: false,
        reason: `USDC views disagree at block ${block.toString()}: erc20 ${erc20.toString()} vs native ${native.toString()}`,
      };
    }
    return { ok: true, raw: erc20, block };
  } catch (err) {
    return {
      ok: false,
      reason: `balance read failed: ${errText(err) ?? "unknown error"}`,
    };
  }
}

// ─── Alerts ────────────────────────────────────────────────────────────────

export type CapitalAlertId =
  | "seeder_balance_unverified"
  | "seeder_balance_low"
  | "seeder_gas_station_exhausted"
  | "seeder_commitment_unverified"
  | "seeder_partial_funding"
  | "seeder_unexplained_balance_change"
  | "seeder_paused"
  | "seeder_reclaim_incomplete";

export interface CapitalAlert {
  id: CapitalAlertId;
  severity: "info" | "warn" | "critical";
  title: string;
  detail: string;
}

/** Structured log line, the convention the log drain pages on (see
 *  cron-live-sync's `event: "alert"` lines). */
export function logCapitalAlert(chainId: number, a: CapitalAlert): void {
  const line = {
    event: "alert",
    alertId: a.id,
    severity: a.severity,
    title: a.title,
    detail: a.detail,
    chainId,
    runbook: "docs/security/key-separation-threat-model.md#8-seeder-capital-engine-d-189",
  };
  if (a.severity === "critical") logger.error(line, `alert: ${a.title}`);
  else if (a.severity === "warn") logger.warn(line, `alert: ${a.title}`);
  else logger.info(line, `alert: ${a.title}`);
}

// ─── Gas Station exhaustion ────────────────────────────────────────────────

const GAS_STATION =
  /gas ?station|paymaster|sponsor|policy limit|spending limit|insufficient[ _](native|gas)|exceed.*(limit|cap)/i;

/** Whether a send failed because Circle's Gas Station would not pay. */
export function isGasStationExhausted(err: unknown): boolean {
  const parts: string[] = [];
  let e: unknown = err;
  for (let i = 0; i < 4 && e; i++) {
    if (e instanceof Error) parts.push(e.message);
    const reason = (e as { errorReason?: unknown }).errorReason;
    if (typeof reason === "string") parts.push(reason);
    e = (e as { cause?: unknown }).cause;
  }
  return GAS_STATION.test(parts.join(" | "));
}

// ─── The pass ──────────────────────────────────────────────────────────────

export interface EngineDeps {
  store: CapitalStore;
  lease: LeaseStore;
  balances: BalanceReads;
  /** Liquidity of a pool and the target it must reach to be funded. */
  poolFunded(poolId: string, targetLiquidity: bigint): Promise<boolean>;
  /** Review F-9 — a market's pool id from the chain, for a reservation a
   *  crashed pass left without one: "absent" when the market was never
   *  created (so nothing was seeded), null when it cannot be read. */
  poolIdOf?(marketId: string): Promise<`0x${string}` | "absent" | null>;
  config: EngineConfig;
  /** Gas the transactions burned (receipts); null when unreadable. Best
   *  effort: an operating-cost record, never a gate. */
  gasCost?(txHashes: readonly string[]): Promise<bigint | null>;
  now(): Date;
  alert?(chainId: number, a: CapitalAlert): void;
}

export interface Ticket {
  id: string;
  marketId: string;
  kind: CommitmentKind;
  amountRaw: bigint;
  balanceBefore: bigint;
}

export type ReserveResult =
  | { kind: "ticket"; ticket: Ticket }
  | { kind: "skip"; reason: string }
  | { kind: "refused"; refusal: Refusal | "duplicate" | "lease_lost"; detail: string };

/** What the caller observed doing the work for one ticket. */
export interface WorkResult {
  /** Hashes (or `circle:<id>`) of every transaction sent for it. */
  txHashes: string[];
  /** The pool is at its seed target (seed/top-up only). */
  poolFunded?: boolean;
  /** The market's pool, once known (for reconciliation). */
  poolId?: string | null;
  error?: unknown;
}

export type Settled = "funded" | "committed" | "partial" | "failed" | "unverified" | "released";

export interface CapitalPass {
  runId: string;
  chainId: number;
  /** Null when commitments are allowed; otherwise why not. */
  blockedReason(): string | null;
  /** Order eligible games and decide which fit, without reserving. */
  plan(candidates: readonly FundingCandidate[], perMarketRaw: bigint): FundingPlan;
  reserve(input: {
    marketId: string;
    kind: CommitmentKind;
    amountRaw: bigint;
    leagueId?: string | null;
    poolId?: string | null;
    /** Review F-10 — the allocation it counts against; default standard. */
    scope?: CapitalScope;
  }): Promise<ReserveResult>;
  /**
   * R-3: call right before a ticket's own sends. Re-reads the balance so the
   * spend is measured from this market's start, not from when the ticket
   * was reserved (a game reserves all its markets first, then works them in
   * turn). Null when the balance cannot be verified: release the ticket.
   */
  begin(ticket: Ticket): Promise<Ticket | null>;
  settle(ticket: Ticket, result: WorkResult): Promise<Settled>;
  /** Give back a ticket whose work never started (nothing was sent). */
  release(ticket: Ticket, why: string): Promise<void>;
  /** The market's funding: none, funded, partly funded, or in flight. */
  marketStatus(marketId: string): Promise<"none" | "funded" | "partial" | "inflight">;
  /** Record USDC returned by reclaiming a settled market. */
  reclaimed(marketId: string, returnedRaw: bigint | null): Promise<void>;
  /** Review F-12 — a reclaim that failed part way: add what came back and
   *  keep the commitment open, so the next reclaim pass finishes it. */
  reclaimIncomplete(marketId: string, returnedRaw: bigint | null, error: string): Promise<void>;
  /** A verified balance now, or null (fail closed). */
  balance(): Promise<bigint | null>;
  close(): Promise<void>;
}

export type OpenResult =
  | { kind: "open"; pass: CapitalPass }
  | { kind: "busy" }
  | { kind: "error"; reason: string };

export async function openCapitalPass(
  deps: EngineDeps,
  chainId: number,
  seeder: `0x${string}`,
): Promise<OpenResult> {
  const cfg = deps.config;
  const alert = (a: CapitalAlert) => {
    (deps.alert ?? logCapitalAlert)(chainId, a);
  };
  const runId = randomUUID();
  const leaseName = `seeder-capital:${String(chainId)}`;
  let held: boolean;
  try {
    held = await deps.lease.acquire(leaseName, runId, deps.now(), cfg.staleMs);
  } catch (err) {
    return {
      kind: "error",
      reason: `lease unreadable: ${errText(err) ?? "unknown error"}`,
    };
  }
  if (!held) return { kind: "busy" };

  const readBalance = async (): Promise<bigint | null> => {
    const r = await verifiedBalance(
      deps.balances,
      seeder,
      Math.floor(deps.now().getTime() / 1000),
      cfg.maxBlockAgeSeconds,
    );
    if (r.ok) return r.raw;
    alert({
      id: "seeder_balance_unverified",
      severity: "critical",
      title: "Seeder balance could not be verified",
      detail: r.reason,
    });
    return null;
  };

  let state: CapitalState;
  let blocked: string | null;
  try {
    await reconcile(deps, chainId, alert);
    const now = deps.now();
    const [control, totals, balanceRaw, last] = await Promise.all([
      deps.store.control(chainId),
      deps.store.totals(chainId, now, cfg.staleMs),
      readBalance(),
      deps.store.lastSnapshot(chainId),
    ]);
    const live = await deps.store.live(chainId);
    const oldUnverified = live.filter(
      (c) =>
        c.status === "unverified" && now.getTime() - c.reservedAt.getTime() > cfg.unverifiedBlockMs,
    );
    state = { ...totals, balanceRaw, blocked: null };
    if (!cfg.live) state.blocked = { kind: "not_activated" };
    else if (cfg.envPaused) state.blocked = { kind: "paused", reason: "SEEDER_CAPITAL_PAUSED=1" };
    else if (control?.paused)
      state.blocked = { kind: "paused", reason: control.reason ?? "paused" };
    else if (control?.gasStationCooldownUntil && control.gasStationCooldownUntil > now) {
      state.blocked = {
        kind: "gas_station_cooldown",
        until: control.gasStationCooldownUntil.toISOString(),
      };
    } else if (oldUnverified.length > 0) {
      state.blocked = {
        kind: "unreconciled",
        detail: `${String(oldUnverified.length)} commitment(s) unverified for over ${String(cfg.unverifiedBlockMs / 3_600_000)}h: resolve with npm run seeder:capital -- resolve`,
      };
    }
    blocked = state.blocked
      ? describe(state.blocked)
      : balanceRaw === null
        ? "balance unverified"
        : null;
    if (state.blocked?.kind === "paused") {
      alert({
        id: "seeder_paused",
        severity: "info",
        title: "Seeder capital paused",
        detail: describe(state.blocked),
      });
    }
    if (balanceRaw !== null && balanceRaw < cfg.lowBalanceAlertRaw) {
      alert({
        id: "seeder_balance_low",
        severity: balanceRaw <= cfg.policy.minReserveRaw ? "critical" : "warn",
        title: "Seeder balance low",
        detail: `${fmt(balanceRaw)} (alert below ${fmt(cfg.lowBalanceAlertRaw)}, reserve ${fmt(cfg.policy.minReserveRaw)})`,
      });
    }
    // Transaction reconciliation of the balance itself: the change since
    // the last snapshot minus every recorded flow. A positive remainder is
    // usually a deposit; anything else is a discrepancy to look at.
    let unexplainedRaw: bigint | null = null;
    if (balanceRaw !== null && last?.balanceRaw != null) {
      const flows = await deps.store.flowsSince(chainId, last.takenAt);
      unexplainedRaw = balanceRaw - last.balanceRaw - flows;
      if (unexplainedRaw !== 0n && state.reservedRaw === 0n) {
        alert({
          id: "seeder_unexplained_balance_change",
          severity: unexplainedRaw > 0n ? "info" : "warn",
          title:
            unexplainedRaw > 0n
              ? "Seeder received USDC"
              : "Seeder balance fell without a recorded commitment",
          detail: `${fmt(unexplainedRaw)} since ${last.takenAt.toISOString()}`,
        });
      }
    }
    await deps.store.snapshot({
      chainId,
      balanceRaw: balanceRaw?.toString() ?? null,
      reservedRaw: state.reservedRaw.toString(),
      exposureRaw: state.exposureRaw.toString(),
      activeMarkets: state.activeMarkets,
      deployedTodayRaw: state.deployedTodayRaw.toString(),
      unexplainedRaw: unexplainedRaw?.toString() ?? null,
      blocked: state.blocked?.kind ?? (balanceRaw === null ? "balance_unverified" : null),
      detail: { runId },
    });
  } catch (err) {
    await deps.lease.release(leaseName, runId).catch(() => undefined);
    return { kind: "error", reason: errText(err) ?? "unknown error" };
  }

  logger.info(
    {
      event: "seeder_capital_pass_open",
      chainId,
      runId,
      balance: state.balanceRaw?.toString() ?? null,
      reserved: state.reservedRaw.toString(),
      exposure: state.exposureRaw.toString(),
      activeMarkets: state.activeMarkets,
      deployedToday: state.deployedTodayRaw.toString(),
      blocked,
    },
    "seeder capital: pass opened",
  );

  const pass: CapitalPass = {
    runId,
    chainId,
    blockedReason: () =>
      state.blocked
        ? describe(state.blocked)
        : state.balanceRaw === null
          ? "balance unverified"
          : null,
    plan(candidates, perMarketRaw) {
      const ordered = prioritize(candidates, cfg.priority, Math.floor(deps.now().getTime() / 1000));
      return planFunding(cfg.policy, state, ordered, perMarketRaw);
    },
    async reserve(input) {
      const marketId = input.marketId.toLowerCase();
      if (input.kind !== "reband") {
        const existing = (await deps.store.live(chainId)).filter((c) => c.marketId === marketId);
        const seed = existing.find((c) => c.kind === "seed");
        if (existing.some((c) => c.status === "unverified" || c.status === "reserved")) {
          return {
            kind: "refused",
            refusal: "unreconciled",
            detail: "this market has a commitment in flight or unverified",
          };
        }
        if (input.kind === "seed" && seed) {
          return { kind: "skip", reason: "already committed; top-up decides separately" };
        }
      }
      const d = decideCommitment(cfg.policy, state, input.amountRaw);
      if (!d.ok) return { kind: "refused", refusal: d.refusal, detail: d.detail };
      // Re-verify right before reserving: the plan's balance may be minutes old.
      const before = await readBalance();
      if (before === null) {
        state = { ...state, balanceRaw: null };
        return { kind: "refused", refusal: "balance_unverified", detail: "balance unverified" };
      }
      state = { ...state, balanceRaw: before };
      const recheck = decideCommitment(cfg.policy, state, input.amountRaw);
      if (!recheck.ok) return { kind: "refused", refusal: recheck.refusal, detail: recheck.detail };
      // Review F-10: the allocation's own limits, read fresh from the store
      // (this pass's earlier reservations included).
      const scope: CapitalScope = input.scope ?? "standard";
      const usage = await deps.store.totals(chainId, deps.now(), cfg.staleMs, scope);
      const alreadyCounted = (await deps.store.live(chainId)).some((c) => c.marketId === marketId);
      const fits = decideAllocation(cfg.policy, scope, usage, input.amountRaw, !alreadyCounted);
      if (!fits.ok) return { kind: "refused", refusal: fits.refusal, detail: fits.detail };
      // Review F-9: a long pass keeps its lease; a pass that lost it (its
      // lease expired and another pass took it) commits nothing more.
      if (deps.lease.renew) {
        const kept = await deps.lease
          .renew(leaseName, runId, deps.now(), cfg.staleMs)
          .catch(() => false);
        if (!kept) {
          return {
            kind: "refused",
            refusal: "lease_lost",
            detail: "the capital lease expired; this pass commits nothing more",
          };
        }
      }
      const id = await deps.store.reserve({
        chainId,
        marketId,
        kind: input.kind,
        runId,
        leagueId: input.leagueId ?? null,
        poolId: input.poolId ?? null,
        reservedRaw: input.amountRaw,
        scope,
      });
      if (!id) {
        return { kind: "refused", refusal: "duplicate", detail: "a live seed commitment exists" };
      }
      state = afterCommitment(state, input.amountRaw);
      logger.info(
        {
          event: "seeder_capital_reserved",
          chainId,
          runId,
          marketId,
          kind: input.kind,
          amount: input.amountRaw.toString(),
        },
        "seeder capital: reserved",
      );
      return {
        kind: "ticket",
        ticket: {
          id,
          marketId,
          kind: input.kind,
          amountRaw: input.amountRaw,
          balanceBefore: before,
        },
      };
    },
    async begin(ticket) {
      const before = await readBalance();
      if (before === null) {
        state = { ...state, balanceRaw: null };
        return null;
      }
      state = { ...state, balanceRaw: before };
      return { ...ticket, balanceBefore: before };
    },
    async settle(ticket, result) {
      if (result.poolId) await deps.store.update(ticket.id, { poolId: result.poolId });
      const err = result.error;
      const gasStation = err !== undefined && isGasStationExhausted(err);
      if (gasStation) {
        const until = new Date(deps.now().getTime() + cfg.gasCooldownMs);
        await deps.store.setControl(chainId, {
          gasStationCooldownUntil: until,
          setBy: `engine:${runId}`,
        });
        state = { ...state, blocked: { kind: "gas_station_cooldown", until: until.toISOString() } };
        alert({
          id: "seeder_gas_station_exhausted",
          severity: "critical",
          title: "Circle Gas Station refused a seeder transaction",
          detail: `no commitments until ${until.toISOString()}: ${errText(err) ?? "unknown error"}`,
        });
      }
      const after = await readBalance();
      const unknownSend = err instanceof MarketSendError && err.phase !== "simulate" && !gasStation;
      const sentRefs = [
        ...result.txHashes,
        ...(err instanceof MarketSendError && err.ref ? [err.ref] : []),
      ];
      // The outcome cannot be proven: keep the capital counted.
      if (after === null || unknownSend) {
        await deps.store.update(ticket.id, {
          status: "unverified",
          txHashes: sentRefs,
          error: errText(err) ?? "balance after the work could not be verified",
        });
        state = { ...state, balanceRaw: after };
        alert({
          id: "seeder_commitment_unverified",
          severity: "critical",
          title: "Seeder commitment outcome unknown",
          detail: `${ticket.kind} for ${ticket.marketId}: ${errText(err) ?? "balance unverified after the work"}`,
        });
        return "unverified";
      }
      const spent = ticket.balanceBefore - after;
      if (deps.gasCost && result.txHashes.length > 0) {
        const gas = await deps.gasCost(result.txHashes).catch(() => null);
        if (gas !== null) await deps.store.update(ticket.id, { gasCostWei: gas });
      }
      state = {
        ...state,
        balanceRaw: after,
        reservedRaw: state.reservedRaw - ticket.amountRaw,
        exposureRaw: state.exposureRaw - ticket.amountRaw + (spent > 0n ? spent : 0n),
      };
      if (spent > ticket.amountRaw) {
        // More left than the ceiling allowed: something else moved the
        // balance. Record it and stop committing for this pass.
        state = {
          ...state,
          blocked: {
            kind: "unreconciled",
            detail: "balance fell more than the commitment allowed",
          },
        };
        alert({
          id: "seeder_unexplained_balance_change",
          severity: "critical",
          title: "Seeder spent more than a commitment allowed",
          detail: `${ticket.marketId}: spent ${fmt(spent)} > reserved ${fmt(ticket.amountRaw)}`,
        });
      }
      if (ticket.kind === "reband") {
        if (spent <= 0n && err !== undefined) {
          await deps.store.update(ticket.id, {
            status: "failed",
            spentRaw: 0n,
            txHashes: sentRefs,
            error: errText(err) ?? null,
          });
          state = { ...state, activeMarkets: state.activeMarkets - 1 };
          return "failed";
        }
        await deps.store.update(ticket.id, {
          status: "committed",
          spentRaw: spent > 0n ? spent : 0n,
          txHashes: sentRefs,
          error: errText(err) ?? null,
        });
        return "committed";
      }
      if (spent <= 0n && (err !== undefined || !result.poolFunded)) {
        // Nothing left the balance: release the capital.
        await deps.store.update(ticket.id, {
          status: "failed",
          spentRaw: 0n,
          txHashes: sentRefs,
          error: errText(err) ?? "no capital was needed",
        });
        state = { ...state, activeMarkets: state.activeMarkets - 1 };
        return "failed";
      }
      await deps.store.update(ticket.id, {
        status: "committed",
        spentRaw: spent > 0n ? spent : 0n,
        txHashes: sentRefs,
        error: errText(err) ?? null,
      });
      if (result.poolFunded && err === undefined) {
        await deps.store.markFunded(chainId, ticket.marketId, deps.now());
        return "funded";
      }
      alert({
        id: "seeder_partial_funding",
        severity: "warn",
        title: "Market partly funded; buys stay closed",
        detail: `${ticket.marketId}: ${fmt(spent)} out, pool below target${err ? `: ${errText(err) ?? ""}` : ""}`,
      });
      return "partial";
    },
    async release(ticket, why) {
      await deps.store.update(ticket.id, {
        status: "failed",
        spentRaw: 0n,
        error: `released: ${why}`,
      });
      state = {
        ...state,
        reservedRaw: state.reservedRaw - ticket.amountRaw,
        exposureRaw: state.exposureRaw - ticket.amountRaw,
        activeMarkets: state.activeMarkets - 1,
        deployedTodayRaw: state.deployedTodayRaw - ticket.amountRaw,
      };
    },
    async marketStatus(marketId) {
      const id = marketId.toLowerCase();
      const mine = (await deps.store.live(chainId)).filter(
        (c) => c.marketId === id && c.kind !== "reband",
      );
      if (mine.length === 0) return "none";
      if (mine.some((c) => c.status === "reserved" || c.status === "unverified")) return "inflight";
      return (await deps.store.isFunded(chainId, id)) ? "funded" : "partial";
    },
    async reclaimed(marketId, returnedRaw) {
      const rows = await deps.store.live(chainId);
      const mine = rows.filter(
        (c) => c.marketId === marketId.toLowerCase() && c.status === "committed",
      );
      let first = true;
      for (const c of mine) {
        // Review F-12: add to what earlier, incomplete reclaims returned.
        const prior = c.returnedRaw ?? 0n;
        await deps.store.update(c.id, {
          status: "reclaimed",
          ...(returnedRaw === null ? {} : { returnedRaw: first ? prior + returnedRaw : prior }),
          ...(returnedRaw === null ? { error: "returned amount unverified" } : {}),
        });
        first = false;
      }
      if (mine.length > 0) {
        logger.info(
          {
            event: "seeder_capital_reclaimed",
            chainId,
            runId,
            marketId,
            returned: returnedRaw?.toString() ?? null,
          },
          "seeder capital: reclaimed",
        );
      }
    },
    async reclaimIncomplete(marketId, returnedRaw, error) {
      const rows = await deps.store.live(chainId);
      const first = rows.find(
        (c) => c.marketId === marketId.toLowerCase() && c.status === "committed",
      );
      if (!first) return;
      await deps.store.update(first.id, {
        ...(returnedRaw === null ? {} : { returnedRaw: (first.returnedRaw ?? 0n) + returnedRaw }),
        error: `reclaim incomplete: ${error}`.slice(0, 500),
      });
      alert({
        id: "seeder_reclaim_incomplete",
        severity: "warn",
        title: "Seeder reclaim failed part way; the next pass retries",
        detail: `${marketId}: ${error}`.slice(0, 300),
      });
    },
    balance: readBalance,
    async close() {
      await deps.lease.release(leaseName, runId).catch((err: unknown) => {
        logger.error(
          { err, chainId },
          "seeder capital: lease release failed; it expires on its own",
        );
      });
    },
  };
  return { kind: "open", pass };
}

/**
 * Settle what earlier passes left open, from the chain: a stale reservation
 * (its pass crashed) or an unverified commitment whose pool is now funded
 * becomes committed and funded. Anything else stays unverified, counted
 * against capital; after `unverifiedBlockMs` it blocks new commitments
 * until the owner resolves it.
 */
async function reconcile(
  deps: EngineDeps,
  chainId: number,
  alert: (a: CapitalAlert) => void,
): Promise<void> {
  const now = deps.now();
  const live = await deps.store.live(chainId);
  const open = live.filter(
    (c: CommitmentRow) =>
      c.status === "unverified" ||
      (c.status === "reserved" && now.getTime() - c.reservedAt.getTime() > deps.config.staleMs),
  );
  for (const c of open) {
    let funded = false;
    let poolId = c.poolId;
    // Review F-9: a pass that crashed before it learned the pool id left a
    // row nothing could heal. Read the pool id from the chain; a market that
    // was never created means nothing was split or seeded.
    if (c.kind !== "reband" && !poolId && deps.poolIdOf) {
      const found = await deps.poolIdOf(c.marketId).catch(() => null);
      if (found === "absent" && c.status === "reserved") {
        await deps.store.update(c.id, {
          status: "failed",
          error: "pass ended before the market was created: nothing seeded",
        });
        continue;
      }
      if (found !== null && found !== "absent") {
        poolId = found;
        await deps.store.update(c.id, { poolId });
      }
    }
    if (c.kind !== "reband" && poolId) {
      try {
        funded = await deps.poolFunded(poolId, c.reservedRaw / SEED_CEILING_FACTOR);
      } catch {
        funded = false;
      }
    }
    if (funded) {
      await deps.store.update(c.id, { status: "committed", error: "reconciled from the pool" });
      await deps.store.markFunded(chainId, c.marketId, now);
      continue;
    }
    if (c.status === "reserved") {
      await deps.store.update(c.id, { status: "unverified", error: "pass ended without settling" });
      alert({
        id: "seeder_commitment_unverified",
        severity: "critical",
        title: "Seeder reservation left open by a crashed pass",
        detail: `${c.kind} for ${c.marketId}, reserved ${c.reservedAt.toISOString()}`,
      });
    }
  }
}

function describe(b: NonNullable<CapitalState["blocked"]>): string {
  switch (b.kind) {
    case "not_activated":
      return "not activated (SEEDER_LIVE)";
    case "paused":
      return `paused: ${b.reason}`;
    case "gas_station_cooldown":
      return `Gas Station cooldown until ${b.until}`;
    case "unreconciled":
      return b.detail;
  }
}

export type { FundingCandidate };
