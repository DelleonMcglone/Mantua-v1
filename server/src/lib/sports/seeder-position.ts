/**
 * Review F-7 — "funded" means the seeder's OWN position holds the target
 * liquidity. Total pool liquidity counts anyone's: someone could add
 * liquidity through a public router, have the seeder skip its seed and the
 * market marked funded, then withdraw and leave buyers an empty pool.
 *
 * Kept free of the seeding module so the capital engine and the combo
 * reader can use it without an import cycle.
 */
import { encodePacked, keccak256 } from "viem";
import type { SupportedChainId } from "../chains.ts";
import {
  MARKET_ABI,
  MARKET_FACTORY_ABI,
  MARKETS_BY_CHAIN,
  MARKETS_PERIPHERY_BY_CHAIN,
  STATE_VIEW_ABI,
} from "../markets-contracts.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import { planMarketPool } from "./market-pool.ts";
import { getRpcClient } from "../rpc-client.ts";

/** The seed's full-range ticks and salt (the router opens every seed so). */
export const SEED_TICK = 887_220;
export const SEED_SALT = `0x${"00".repeat(32)}` as const;

/** v4 Position.calculatePositionKey: keccak256(abi.encodePacked(owner,
 *  tickLower, tickUpper, salt)). The owner is the seeder's router. */
export function positionKey(
  owner: `0x${string}`,
  tickLower: number,
  tickUpper: number,
): `0x${string}` {
  return keccak256(
    encodePacked(
      ["address", "int24", "int24", "bytes32"],
      [owner, tickLower, tickUpper, SEED_SALT],
    ),
  );
}

/**
 * The liquidity in the seeder router's full-range seed position for a pool.
 * 0 when no seeder router is configured: nothing of ours can be there.
 */
export async function seederPositionLiquidity(
  poolId: `0x${string}`,
  chainId: SupportedChainId,
): Promise<bigint> {
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  const router = periphery?.seederLiquidityRouter ?? null;
  if (!periphery || !router) return 0n;
  return getRpcClient(chainId).readContract({
    address: periphery.stateView,
    abi: STATE_VIEW_ABI,
    functionName: "getPositionLiquidity",
    args: [poolId, positionKey(router, -SEED_TICK, SEED_TICK)],
  });
}

/**
 * Review F-9 — a market's pool id read from the chain: "absent" when the
 * factory has no market for the id (it was never created), null when the
 * markets are not deployed on this chain.
 */
export async function seedPoolIdOf(
  marketId: string,
  chainId: SupportedChainId,
): Promise<`0x${string}` | "absent" | null> {
  const markets = MARKETS_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !dm) return null;
  const client = getRpcClient(chainId);
  const market = await client.readContract({
    address: markets.factory,
    abi: MARKET_FACTORY_ABI,
    functionName: "marketOf",
    args: [marketId as `0x${string}`],
  });
  if (market === "0x0000000000000000000000000000000000000000") return "absent";
  const yesToken = await client.readContract({
    address: market,
    abi: MARKET_ABI,
    functionName: "yesToken",
  });
  return planMarketPool(yesToken, markets.collateral, dm.hook, 0.5).poolId;
}
