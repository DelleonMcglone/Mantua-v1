/**
 * Review F-17 / re-check D-5 — who acts as the registry operator, and where
 * an operator write must go. Read from the chain on every call, so seeding
 * and the halt watchdog agree with each other after any seat move.
 */
import type { PublicClient } from "viem";
import { REGISTRY_ABI } from "../markets-contracts.ts";
import type { DynamicMarketDeployment } from "../v4-contracts.ts";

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
 * Review F-17 — who acts as operator, and where an operator write goes, both
 * read from the chain on every call (re-check D-5): while the configured
 * recovery contract holds the seat, its primary acts and writes go to the
 * contract; otherwise (no contract, or the seat was handed on) the
 * registry's operator acts and writes go to the registry.
 */
export async function resolveOperator(
  client: Pick<PublicClient, "readContract">,
  dm: DynamicMarketDeployment,
): Promise<{ acting: `0x${string}`; writeTarget: `0x${string}` }> {
  const operator = await client.readContract({
    address: dm.registry,
    abi: REGISTRY_ABI,
    functionName: "operator",
  });
  if (dm.operatorRecovery && operator.toLowerCase() === dm.operatorRecovery.toLowerCase()) {
    const primary = await client.readContract({
      address: dm.operatorRecovery,
      abi: RECOVERY_PRIMARY_ABI,
      functionName: "primary",
    });
    return { acting: primary, writeTarget: dm.operatorRecovery };
  }
  return { acting: operator, writeTarget: dm.registry };
}

/** The key that acts as operator (see `resolveOperator`). */
export async function actingOperator(
  client: Pick<PublicClient, "readContract">,
  dm: DynamicMarketDeployment,
): Promise<`0x${string}`> {
  return (await resolveOperator(client, dm)).acting;
}
