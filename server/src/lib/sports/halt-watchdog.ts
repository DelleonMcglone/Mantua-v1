/**
 * Review F-8 — a finished game's pool stays closed, whatever the keeper
 * key writes.
 *
 * The hook halts a pool on FINAL, RESOLVED or VOID, but `updateMarket`
 * accepts any state, so a stolen keeper key can write LIVE after FINAL and
 * reopen trading; a keeper that goes silent after a game leaves the pool
 * open until the 12-hour backstop. The deployed registry cannot be changed
 * without redeploying the market stack, so this closes the gap with a role
 * the keeper key does not hold: the registry OPERATOR pauses every pool
 * whose stored game is final or cancelled. Only the operator can unpause,
 * so the keeper key cannot undo it.
 *
 * A pause blocks swaps and liquidity adds (the hook's `requireTradeable`);
 * removals and redemptions are not hooked, so the seed can still be
 * reclaimed and holders still paid.
 *
 * Runs on the live-sync tick after the keeper. The operator is the Circle
 * seeder wallet (D-188); without its configuration this signs nothing and
 * logs an error for every finished pool left unpaused.
 */
import type { DB } from "../../db/client.ts";
import type { PublicClient } from "viem";
import type { Alert } from "../alerts.ts";
import { logger } from "../logger.ts";
import { ARC_CHAIN_ID, type SupportedChainId } from "../chains.ts";
import { REGISTRY_ABI } from "../markets-contracts.ts";
import { getRpcClient } from "../rpc-client.ts";
import {
  DYNAMIC_MARKET_BY_CHAIN,
  operatorWriteTarget,
  type DynamicMarketDeployment,
} from "../v4-contracts.ts";
import type { MarketWriter } from "./market-writer.ts";
import { seederWriter } from "./markets-onchain.ts";
import { listHaltCandidates } from "./store.ts";

/** Stored statuses after which a pool must never trade again. Postponed
 *  matches the keeper, which writes it as the terminal VOID. */
const FINISHED = new Set(["final", "cancelled", "postponed"]);

export interface HaltCandidate {
  marketId: `0x${string}`;
  poolId: `0x${string}`;
  eventStatus: string;
}

export interface HaltInput {
  marketId: `0x${string}`;
  poolId: `0x${string}`;
  eventStatus: string;
  onChain: { registered: boolean; paused: boolean } | null;
}

/** The pools to pause: registered, not yet paused, and their game is over. */
export function planHalts(inputs: readonly HaltInput[]): HaltInput[] {
  return inputs.filter(
    (i) =>
      FINISHED.has(i.eventStatus) &&
      i.onChain !== null &&
      i.onChain.registered &&
      !i.onChain.paused,
  );
}

export interface HaltWatchdogDeps {
  writer: MarketWriter | null;
  client: Pick<PublicClient, "readContract">;
  candidates: (db: DB, chainId: SupportedChainId) => Promise<HaltCandidate[]>;
  /** Where alerts go; default: the structured `event: "alert"` log line the
   *  log drain pages on. */
  alert: (a: Alert) => void;
}

const RUNBOOK = "docs/ops/readiness/emergency-shutdown.md (S1), then pause the pool by hand";

/** The structured alert line (the live-sync convention). */
export function logWatchdogAlert(a: Alert): void {
  logger[a.severity === "critical" ? "error" : "warn"](
    {
      event: "alert",
      alertId: a.id,
      severity: a.severity,
      title: a.title,
      detail: a.detail,
      runbook: a.runbook,
    },
    `alert: ${a.title}`,
  );
}

/**
 * Review F-8 follow-up — what the watchdog pages on. Pure.
 *  - `halt_watchdog_blocked` (critical): finished pools are unpaused and the
 *    watchdog cannot pause them (no signer, or the signer is not the
 *    registry operator).
 *  - `halt_watchdog_failed` (critical): a state read or a setPaused failed.
 */
export function watchdogAlerts(
  outcome:
    | { kind: "blocked"; reason: string; unpaused: readonly string[] }
    | { kind: "ran"; failures: readonly { marketId: string; error: string }[] },
): Alert[] {
  if (outcome.kind === "blocked") {
    if (outcome.unpaused.length === 0) return [];
    return [
      {
        id: "halt_watchdog_blocked",
        severity: "critical",
        title: "Finished markets are tradeable and the halt watchdog cannot pause them",
        detail: `${outcome.reason}; unpaused: ${outcome.unpaused.slice(0, 10).join(", ")}`.slice(
          0,
          500,
        ),
        runbook: RUNBOOK,
      },
    ];
  }
  if (outcome.failures.length === 0) return [];
  return [
    {
      id: "halt_watchdog_failed",
      severity: "critical",
      title: "Halt watchdog could not check or pause every finished market",
      detail: outcome.failures
        .slice(0, 5)
        .map((f) => `${f.marketId}: ${f.error}`)
        .join("; ")
        .slice(0, 500),
      runbook: RUNBOOK,
    },
  ];
}

export interface HaltWatchdogResult {
  checked: number;
  planned: number;
  paused: number;
  /** The setPaused transactions, for the audit trail and gas accounting. */
  txHashes: `0x${string}`[];
  failures: { marketId: string; error: string }[];
}

export async function runHaltWatchdog(
  db: DB,
  chainId: SupportedChainId = ARC_CHAIN_ID,
  deps: Partial<HaltWatchdogDeps> = {},
): Promise<
  | HaltWatchdogResult
  | "disabled (not deployed)"
  | "disabled (no operator signer)"
  | "disabled (signer is not the registry operator)"
> {
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!dm) return "disabled (not deployed)";
  const alert = deps.alert ?? logWatchdogAlert;
  const client = deps.client ?? getRpcClient(chainId);
  const rows = await (deps.candidates ?? listHaltCandidates)(db, chainId);
  const finished = rows.filter((r) => FINISHED.has(r.eventStatus));
  // One failed read skips only that pool this tick, not every pause.
  const reads = await Promise.allSettled(
    finished.map(async (r): Promise<HaltInput> => {
      const st = await client.readContract({
        address: dm.registry,
        abi: REGISTRY_ABI,
        functionName: "marketState",
        args: [r.poolId],
      });
      return {
        marketId: r.marketId,
        poolId: r.poolId,
        eventStatus: r.eventStatus,
        onChain: { registered: st.registered, paused: st.paused },
      };
    }),
  );
  const inputs: HaltInput[] = [];
  const readFailures: { marketId: string; error: string }[] = [];
  reads.forEach((res, k) => {
    if (res.status === "fulfilled") inputs.push(res.value);
    else {
      const error = res.reason instanceof Error ? res.reason.message : String(res.reason);
      logger.error({ marketId: finished[k]?.marketId, error }, "halt watchdog: state read failed");
      readFailures.push({ marketId: finished[k]?.marketId ?? "?", error });
    }
  });
  const plan = planHalts(inputs);
  const writer = deps.writer === undefined ? seederWriter(chainId) : deps.writer;
  if (!writer) {
    if (plan.length > 0) {
      logger.error(
        { chainId, unpaused: plan.map((p) => p.marketId) },
        "halt watchdog: finished pools are not paused and no operator signer is configured (review F-8)",
      );
    }
    for (const a of watchdogAlerts({
      kind: "blocked",
      reason: "no operator signer",
      unpaused: plan.map((p) => p.marketId),
    })) {
      alert(a);
    }
    return "disabled (no operator signer)";
  }
  // Only the registry operator can pause. A writer that is some other key
  // (the market-signer fallback) would revert on every tick; say so loudly
  // instead.
  const operator = await actingOperator(client, dm);
  if (operator.toLowerCase() !== writer.address.toLowerCase()) {
    if (plan.length > 0) {
      logger.error(
        { chainId, operator, signer: writer.address, unpaused: plan.map((p) => p.marketId) },
        "halt watchdog: finished pools are not paused and the signer is not the registry operator (review F-8)",
      );
    }
    for (const a of watchdogAlerts({
      kind: "blocked",
      reason: "the signer is not the registry operator",
      unpaused: plan.map((p) => p.marketId),
    })) {
      alert(a);
    }
    return "disabled (signer is not the registry operator)";
  }
  const result: HaltWatchdogResult = {
    checked: inputs.length,
    planned: plan.length,
    paused: 0,
    txHashes: [],
    failures: [...readFailures],
  };
  for (const p of plan) {
    try {
      const hash = await writer.send({
        address: operatorWriteTarget(dm),
        abi: REGISTRY_ABI,
        functionName: "setPaused",
        args: [p.poolId, true],
      });
      result.paused += 1;
      result.txHashes.push(hash);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.error(
        { marketId: p.marketId, poolId: p.poolId, err },
        "halt watchdog: setPaused failed",
      );
      result.failures.push({ marketId: p.marketId, error });
    }
  }
  for (const a of watchdogAlerts({ kind: "ran", failures: result.failures })) alert(a);
  return result;
}

const RECOVERY_PRIMARY_ABI = [
  {
    type: "function",
    name: "primary",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
] as const;

/**
 * Review F-17 — the key that acts as operator: the registry's operator, or,
 * while the configured recovery contract holds the seat, its primary.
 */
export async function actingOperator(
  client: Pick<PublicClient, "readContract">,
  dm: DynamicMarketDeployment,
): Promise<`0x${string}`> {
  const operator = await client.readContract({
    address: dm.registry,
    abi: REGISTRY_ABI,
    functionName: "operator",
  });
  if (dm.operatorRecovery && operator.toLowerCase() === dm.operatorRecovery.toLowerCase()) {
    return client.readContract({
      address: dm.operatorRecovery,
      abi: RECOVERY_PRIMARY_ABI,
      functionName: "primary",
    });
  }
  return operator;
}
