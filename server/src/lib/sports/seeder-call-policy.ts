/**
 * Review F-15 — what the seeder wallet may call, by address AND function.
 *
 * The seeder used to share the agent's call allowlist, which checks the
 * address only and includes the old public test router, PositionManager,
 * Permit2 and USDC (so `transfer`/`approve` to anyone). The seeder holds
 * the market float, so it gets its own narrow list: each function on the
 * contract it belongs to, and approvals only to contracts the seeding flow
 * spends through. Nothing else passes, a USDC `transfer` included.
 */
import type { SupportedChainId } from "../chains.ts";
import { MARKETS_BY_CHAIN, MARKETS_PERIPHERY_BY_CHAIN } from "../markets-contracts.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import type { ContractCall } from "./market-writer.ts";

/** Market and outcome-token addresses read from our factory on chain
 *  (never user input), per chain. */
const dynamicByChain = new Map<number, Set<string>>();

export function allowSeederContracts(
  chainId: SupportedChainId,
  addrs: readonly (string | null | undefined)[],
): void {
  let set = dynamicByChain.get(chainId);
  if (!set) {
    set = new Set();
    dynamicByChain.set(chainId, set);
  }
  for (const a of addrs) if (a && a.startsWith("0x")) set.add(a.toLowerCase());
}

/** Functions a factory-made Market or outcome token may receive. */
const MARKET_FUNCTIONS = new Set(["split", "merge", "redeem", "redeemInvalid", "approve"]);

/**
 * Whether the seeder may send `call` on this chain. Fixed contracts allow
 * only their own functions; factory-made contracts allow split / merge /
 * redeem / approve; an `approve` must name a spender the seeding flow
 * uses (the seeder's router, the swap router for re-banding, or a
 * factory-made Market).
 */
export function seederMayCall(chainId: SupportedChainId, call: ContractCall): boolean {
  const markets = MARKETS_BY_CHAIN[chainId];
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !periphery || !dm) return false;
  const dynamic = dynamicByChain.get(chainId) ?? new Set<string>();
  const lower = (a: string | null | undefined) => (a ?? "").toLowerCase();
  const to = lower(call.address);
  const fn = call.functionName;

  const fixed: [string | null | undefined, readonly string[]][] = [
    // Review F-17: once the recovery contract holds the seat, operator
    // writes go to it, and the registry itself takes none from the seeder.
    [dm.operatorRecovery ? dm.operatorRecovery : dm.registry, ["registerPool", "setPaused"]],
    [dm.operatorRecovery ? dm.registry : null, []],
    [dm.poolManager, ["initialize"]],
    [markets.factory, ["createMarketIfAbsent"]],
    [periphery.seederLiquidityRouter, ["modifyLiquidity"]],
    [periphery.poolSwapTest, ["swap"]],
  ];
  for (const [addr, fns] of fixed) {
    if (addr && to === lower(addr)) return fns.includes(fn);
  }

  const isCollateral = to === lower(markets.collateral);
  if (!isCollateral && !dynamic.has(to)) return false;
  if (isCollateral && fn !== "approve") return false;
  if (!MARKET_FUNCTIONS.has(fn)) return false;
  if (fn !== "approve") return true;

  const spender = lower(typeof call.args?.[0] === "string" ? call.args[0] : "");
  const spenders = new Set(
    [periphery.seederLiquidityRouter, periphery.poolSwapTest].filter(Boolean).map(lower),
  );
  return spender !== "" && (spenders.has(spender) || dynamic.has(spender));
}

/** Test hook. */
export function resetSeederContractsForTests(): void {
  dynamicByChain.clear();
}
