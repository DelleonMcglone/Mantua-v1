/**
 * Review F-17 — standing alerts from the OperatorRecovery contract's state,
 * served at /api/ops/alerts and its probe. The contract's events
 * (`EmergencyPaused`, `ChangeInitiated`, `ChangeCancelled`) each leave a
 * state behind, so the state is read rather than the logs: a lock, a
 * pending change and a moved seat stay visible until they are resolved,
 * and nothing is missed between two reads.
 *
 * Any of these that the owner did not do means a key is exposed
 * (docs/security/operator-recovery.md).
 */
import type { PublicClient } from "viem";
import type { Alert } from "../alerts.ts";
import { ARC_CHAIN_ID, type SupportedChainId } from "../chains.ts";
import { REGISTRY_ABI } from "../markets-contracts.ts";
import { getRpcClient } from "../rpc-client.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";

const RUNBOOK = "docs/security/operator-recovery.md";

export const OPERATOR_RECOVERY_STATE_ABI = [
  {
    type: "function",
    name: "locked",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "pending",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { type: "uint8", name: "kind" },
      { type: "address", name: "target" },
      { type: "uint64", name: "readyAt" },
    ],
  },
] as const;

/** `OperatorRecovery.Kind`, in the contract's order. */
const KIND_LABEL = [
  "none",
  "replace the primary (seeder) wallet",
  "hand the operator seat to another address",
  "rotate the recovery key",
  "set the keeper",
] as const;

export interface RecoveryState {
  /** The configured recovery contract. */
  recovery: `0x${string}`;
  /** `registry.operator()` right now. */
  seatHolder: `0x${string}`;
  locked: boolean;
  pending: { kind: number; target: `0x${string}`; readyAt: number };
}

/** Pure: the alerts a recovery-contract state raises. */
export function recoveryAlertsFrom(state: RecoveryState): Alert[] {
  const alerts: Alert[] = [];
  if (state.seatHolder.toLowerCase() !== state.recovery.toLowerCase()) {
    alerts.push({
      id: "operator_recovery_seat_moved",
      severity: "critical",
      title: "The recovery contract no longer holds the operator seat",
      detail: `registry.operator() is ${state.seatHolder}, not the configured recovery contract ${state.recovery}. A handover completed. If you did not do it, the recovery key is exposed.`,
      runbook: RUNBOOK,
    });
  }
  if (state.locked) {
    alerts.push({
      id: "operator_recovery_locked",
      severity: "critical",
      title: "Emergency pause: the operator is locked",
      detail:
        "The recovery key called emergencyPause(): every pool is paused, and the seeder cannot unpause, register pools or move the seed until releaseLock(). If you did not do it, the recovery key is exposed.",
      runbook: RUNBOOK,
    });
  }
  if (state.pending.kind !== 0) {
    const what = KIND_LABEL[state.pending.kind] ?? `kind ${String(state.pending.kind)}`;
    alerts.push({
      id: "operator_recovery_change_pending",
      severity: "critical",
      title: "A recovery change is waiting out its delay",
      detail: `A change to ${what} (target ${state.pending.target}) can complete at ${new Date(state.pending.readyAt * 1000).toISOString()}. If you did not start it, cancel it before then and treat the recovery key as exposed.`,
      runbook: RUNBOOK,
    });
  }
  return alerts;
}

/**
 * Reads the configured chain's recovery contract. No contract configured:
 * no alerts. A failed read is a warning, not silence.
 */
export async function operatorRecoveryAlerts(
  chainId: SupportedChainId = ARC_CHAIN_ID,
  client: Pick<PublicClient, "readContract"> = getRpcClient(chainId),
): Promise<Alert[]> {
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  const recovery = dm?.operatorRecovery;
  if (!dm || !recovery) return [];
  try {
    const [seatHolder, locked, pending] = await Promise.all([
      client.readContract({ address: dm.registry, abi: REGISTRY_ABI, functionName: "operator" }),
      client.readContract({
        address: recovery,
        abi: OPERATOR_RECOVERY_STATE_ABI,
        functionName: "locked",
      }),
      client.readContract({
        address: recovery,
        abi: OPERATOR_RECOVERY_STATE_ABI,
        functionName: "pending",
      }),
    ]);
    return recoveryAlertsFrom({
      recovery,
      seatHolder,
      locked,
      pending: { kind: pending[0], target: pending[1], readyAt: Number(pending[2]) },
    });
  } catch (err) {
    return [
      {
        id: "operator_recovery_unreadable",
        severity: "warn",
        title: "The recovery contract's state could not be read",
        detail: `${(err instanceof Error ? err.message : String(err)).slice(0, 160)}. A lock, a pending change or a moved seat would not show until this read works.`,
        runbook: RUNBOOK,
      },
    ];
  }
}
