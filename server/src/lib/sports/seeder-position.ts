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
import { MARKETS_PERIPHERY_BY_CHAIN, STATE_VIEW_ABI } from "../markets-contracts.ts";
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
