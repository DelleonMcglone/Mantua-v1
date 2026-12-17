/**
 * Seeder capital engine (D-189) — the production wiring: the database
 * store, the shared job lease, Arc balance reads and the pool liquidity
 * read. Kept apart from engine.ts so the engine stays testable without a
 * database or a chain.
 */
import { db } from "../../db/client.ts";
import { env } from "../../env.ts";
import type { SupportedChainId } from "../chains.ts";
import { drizzleLeaseStore } from "../job-lease.ts";
import { MARKETS_BY_CHAIN, MARKETS_PERIPHERY_BY_CHAIN } from "../markets-contracts.ts";
import { getRpcClient } from "../rpc-client.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import {
  engineConfigFromEnv,
  type EngineDeps,
  openCapitalPass,
  type OpenResult,
} from "./engine.ts";
import { drizzleCapitalStore } from "./store.ts";

const ERC20_BALANCE_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const STATE_VIEW_LIQUIDITY_ABI = [
  {
    type: "function",
    name: "getLiquidity",
    stateMutability: "view",
    inputs: [{ name: "poolId", type: "bytes32" }],
    outputs: [{ name: "liquidity", type: "uint128" }],
  },
] as const;

export function liveEngineDeps(chainId: SupportedChainId): EngineDeps | null {
  const markets = MARKETS_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !dm) return null;
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  if (!periphery) return null;
  const rpc = getRpcClient(chainId);
  return {
    store: drizzleCapitalStore(db),
    lease: drizzleLeaseStore(db),
    balances: {
      // R-2: never a cached block number (viem caches 4 s by default, and Arc's
      // chain has no blockTime), or a read right after a send sees the old balance.
      blockNumber: () => rpc.getBlockNumber({ cacheTime: 0 }),
      blockTimestamp: async (block) => (await rpc.getBlock({ blockNumber: block })).timestamp,
      erc20Balance: (address, block) =>
        rpc.readContract({
          address: markets.collateral,
          abi: ERC20_BALANCE_ABI,
          functionName: "balanceOf",
          args: [address],
          blockNumber: block,
        }),
      nativeBalance: (address, block) => rpc.getBalance({ address, blockNumber: block }),
    },
    poolFunded: async (poolId, targetLiquidity) => {
      const liquidity = await rpc.readContract({
        address: periphery.stateView,
        abi: STATE_VIEW_LIQUIDITY_ABI,
        functionName: "getLiquidity",
        args: [poolId as `0x${string}`],
      });
      return liquidity >= targetLiquidity;
    },
    gasCost: async (hashes) => {
      let total = 0n;
      for (const h of hashes) {
        if (!h.startsWith("0x")) continue;
        const r = await rpc.getTransactionReceipt({ hash: h as `0x${string}` });
        total += r.gasUsed * r.effectiveGasPrice;
      }
      return total;
    },
    config: engineConfigFromEnv(env as unknown as Record<string, string | undefined>),
    now: () => new Date(),
  };
}

/** Open a pass for `seeder` on `chainId`; error when the chain has no
 *  markets deployment. */
export async function openSeederCapital(
  chainId: SupportedChainId,
  seeder: `0x${string}`,
  deps: EngineDeps | null = liveEngineDeps(chainId),
): Promise<OpenResult> {
  if (!deps) return { kind: "error", reason: "markets not deployed on this chain" };
  return openCapitalPass(deps, chainId, seeder);
}
