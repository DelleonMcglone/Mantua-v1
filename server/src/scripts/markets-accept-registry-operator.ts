/**
 * Key separation — the Circle seeder accepts the MarketStateRegistry
 * operator role: `npm run markets:accept-registry-operator -w @mantua/server`.
 * Runs only after the current operator has called proposeOperator(seeder):
 * it checks pendingOperator() first, simulates from the seeder, then
 * sends acceptOperator() through Circle and waits for the receipt.
 */
import { encodeFunctionData } from "viem";
import { env } from "../env.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { registerDynamicTargets } from "../lib/circle/allowed-targets.ts";
import { awaitReceipt, createAgentContractExecution } from "../lib/circle/execute.ts";
import { REGISTRY_ABI } from "../lib/markets-contracts.ts";
import { getRpcClient } from "../lib/rpc-client.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../lib/v4-contracts.ts";

async function main(): Promise<void> {
  const walletId = env.SEEDER_WALLET_ID;
  const seeder = env.SEEDER_ADDRESS as `0x${string}` | undefined;
  const dm = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID];
  if (!walletId || !seeder || !dm) throw new Error("SEEDER_WALLET_ID / SEEDER_ADDRESS unset");
  const rpc = getRpcClient(ARC_CHAIN_ID);
  const pending = await rpc.readContract({
    address: dm.registry,
    abi: REGISTRY_ABI,
    functionName: "pendingOperator",
  });
  if (pending.toLowerCase() !== seeder.toLowerCase()) {
    throw new Error(`pendingOperator is ${pending}, not the seeder: proposeOperator first`);
  }
  await rpc.simulateContract({
    account: seeder,
    address: dm.registry,
    abi: REGISTRY_ABI,
    functionName: "acceptOperator",
  });
  registerDynamicTargets([dm.registry]);
  const callData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "acceptOperator" });
  const { id } = await createAgentContractExecution({ walletId, to: dm.registry, callData });
  const r = await awaitReceipt(id, { timeoutMs: 120_000 });
  console.log(`acceptOperator confirmed: ${r.txHash}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
