import { parseAbi } from "viem";
import { ARC_CHAIN_ID, type SupportedChainId } from "./chains.ts";

/**
 * Sports-market settlement layer (MarketFactory + Resolver) and the
 * market-pool v4 periphery, per chain.
 *
 * Arc Mainnet: deployed 2026-09-30 (H-009 / L-018 —
 * `deploy/dynamic-market/README.md`). A chain with no entry degrades
 * gracefully (market creation/resolution and on-chain market reads are
 * skipped). The 2026-09-23 Base deployment is superseded. Markets only
 * OPEN when the server also holds the operator's signing key
 * (`MARKET_SIGNER_PRIVATE_KEY`, see markets-onchain.ts).
 */

export interface MarketsDeployment {
  factory: `0x${string}`;
  resolver: `0x${string}`;
  collateral: `0x${string}`;
}

export interface MarketsPeriphery {
  poolSwapTest: `0x${string}` | null;
  poolModifyLiquidityTest: `0x${string}` | null;
  /** R-1 — the seeder's own liquidity router (contracts/src/markets/
   *  SeederLiquidityRouter.sol): only the registry operator can change its
   *  positions. Null until the owner deploys it; while null, no market is
   *  seeded and no seed is reclaimed. Never seed through
   *  poolModifyLiquidityTest: anyone can withdraw positions it holds. */
  seederLiquidityRouter: `0x${string}` | null;
  stateView: `0x${string}`;
  quoter: `0x${string}`;
  positionDescriptor: `0x${string}` | null;
  positionManager: `0x${string}`;
}

/**
 * Per-chain markets settlement layer (contracts/script/DeployMarkets.s.sol).
 * Arc Mainnet 2026-09-30: `resolver.factory()` ↔ `factory.resolver()` and
 * the collateral (Arc USDC, the 6-decimal view of the gas token) checked
 * on-chain.
 */
export const MARKETS_BY_CHAIN: Partial<Record<SupportedChainId, MarketsDeployment>> = {
  [ARC_CHAIN_ID]: {
    factory: "0x52e8c370Ff772408b925f8524f49BFd1B96Beb93",
    resolver: "0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281",
    collateral: "0x3600000000000000000000000000000000000000",
  },
};

/**
 * Per-chain market-pool periphery (the Dynamic Market PoolManager's
 * routers/lens). Arc Mainnet: DeployMarketPeriphery.s.sol against the DM
 * PoolManager, 2026-09-30 — each contract's poolManager()/manager() was
 * checked on-chain to return it.
 */
export const MARKETS_PERIPHERY_BY_CHAIN: Partial<Record<SupportedChainId, MarketsPeriphery>> = {
  [ARC_CHAIN_ID]: {
    poolSwapTest: "0x76578c4EA626bEe114e5B72939e7927eF5f1CAbF",
    poolModifyLiquidityTest: "0x0cd79B383c3f10F786bF9B942F791283dFB4d6e6",
    stateView: "0x8F76Bba1695798E9ddDb0Da6c67c2900fe0f5deF",
    quoter: "0x1791972C76a8Bcb9da83E50B9435612590a0102f",
    positionDescriptor: "0x6A8Ce701aB14a2909F22a18063426fEE016A36da",
    positionManager: "0x17a69A23F3c0F7F0dCA6391f967C020BaC0906da",
    // v3 (review F-17: the seeder is the recovery contract's primary):
    // deployed 2026-12-19 by the owner (tx 0xa9a360f9…6d7a, block
    // 37098917). manager(), registry() and recovery() are the DM
    // PoolManager, the v3 registry and OperatorRecovery; seeder() is the
    // Circle seeder; Sourcify bytecode match. v2 (0xcC4e…05A3, bound to the
    // previous registry) is superseded and is the rollback target; v1
    // (0xbAB0…) is retired: see RETIRED_SEEDER_ROUTERS.
    seederLiquidityRouter: "0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258",
  },
};

export const MARKET_FACTORY_ABI = parseAbi([
  "function createMarketIfAbsent(bytes32 marketId, uint64 startsAt, string label) returns (address market, bool created)",
  "function marketOf(bytes32 marketId) view returns (address)",
]);

export const RESOLVER_CONTRACT_ABI = parseAbi([
  "function freeze(bytes32 marketId)",
  "function resolve(bytes32 marketId, uint8 outcome)",
  "function voidMarket(bytes32 marketId)",
]);

export const MARKET_ABI = parseAbi([
  "function yesToken() view returns (address)",
  "function noToken() view returns (address)",
  "function state() view returns (uint8)",
  "function redeem()",
  "function redeemInvalid()",
  // Review N1: declared so a revert decodes to its name (the reclaim pass
  // tells a losing side's harmless revert from a real failure).
  "error NothingToRedeem()",
  "error NotRedeemable()",
]);

export const POOL_MANAGER_INIT_ABI = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function initialize(PoolKey key, uint160 sqrtPriceX96) returns (int24 tick)",
]);

export const REGISTRY_ABI = parseAbi([
  "function registerPool(bytes32 poolId, uint64 kickoffTimestamp, uint64 resolutionTimestamp, bool yesIsToken0, uint8 outcomeDecimals, bool playoffs)",
  "function isRegistered(bytes32 poolId) view returns (bool)",
  "function keeper() view returns (address)",
  "function setKeeper(address next)",
  // Key separation: the seeder becomes the operator (two-step transfer).
  "function operator() view returns (address)",
  "function pendingOperator() view returns (address)",
  "function proposeOperator(address next)",
  "function acceptOperator()",
  // K-01 — the keeper's three permitted writes (spec §4.1) and the state the
  // hook reads (spec §4); `lastUpdate` is what §22 staleness measures from.
  "function updateMarket(bytes32 poolId, uint16 modelProbability, uint16 confidence, uint8 eventState)",
  "struct MarketState { uint16 modelProbability; uint16 confidence; uint8 eventState; uint64 kickoffTimestamp; uint64 resolutionTimestamp; bool registered; bool paused; uint64 lastUpdate; bool yesIsToken0; uint8 outcomeDecimals; bool playoffs; }",
  "function marketState(bytes32 poolId) view returns (MarketState)",
  // Review F-8 — the operator's halt for a finished game (halt-watchdog.ts).
  "function setPaused(bytes32 poolId, bool paused)",
]);

/**
 * The Dynamic Market Hook's read surface for the D-105 fee model: `quoteFee`
 * runs the same pricing path as `beforeSwap` (H-012), and every swap emits
 * `MarketFeeUpdated` with the same decomposition (H-011).
 */
export const DYNAMIC_MARKET_HOOK_ABI = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct Breakdown { uint24 minRate; uint24 liquidityPremium; uint24 volatilityPremium; uint24 activityPremium; uint24 uncertaintyPremium; uint24 rate; uint16 probabilityBps; bool playoffs; bool stale; }",
  "function quoteFee(PoolKey key, SwapParams params) view returns (uint24 fee, Breakdown breakdown, uint256 notional, uint256 cap)",
  "event MarketFeeUpdated(bytes32 indexed poolId, Breakdown breakdown, uint24 effectiveFee)",
]);

export const STATE_VIEW_ABI = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
  "function getPositionLiquidity(bytes32 poolId, bytes32 positionId) view returns (uint128 liquidity)",
]);

export const MARKET_SPLIT_ABI = parseAbi([
  "function split(uint256 amount)",
  "function merge(uint256 amount)",
]);

export const ERC20_APPROVE_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
]);

/** Seeder routers that must never be configured again (review F-1). */
export const RETIRED_SEEDER_ROUTERS: readonly `0x${string}`[] = [
  "0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e", // v1: no price guard
];

/** SeederLiquidityRouter v2: every add carries a price guard. */
export const SEEDER_ROUTER_ABI = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct ModifyLiquidityParams { int24 tickLower; int24 tickUpper; int256 liquidityDelta; bytes32 salt; }",
  "struct PriceGuard { uint160 target; uint160 min; uint160 max; }",
  "function modifyLiquidity(PoolKey key, ModifyLiquidityParams params, bytes hookData, PriceGuard guard) returns (int256)",
  "error NotOperator()",
  "error BadPriceGuard()",
  "error PriceOutOfBounds(uint160 sqrtPriceX96, uint160 min, uint160 max)",
]);

/** Removals carry no guard (the router ignores it for them). */
export const NO_PRICE_GUARD = { target: 0n, min: 0n, max: 0n } as const;

/**
 * The guard for a seed or top-up: land at `target`, refuse outside ±1% of
 * its sqrt price (about ±2% of the price).
 */
export function seedPriceGuard(target: bigint): { target: bigint; min: bigint; max: bigint } {
  return { target, min: (target * 99n) / 100n, max: (target * 101n) / 100n };
}

export const LP_ROUTER_ABI = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct ModifyLiquidityParams { int24 tickLower; int24 tickUpper; int256 liquidityDelta; bytes32 salt; }",
  "function modifyLiquidity(PoolKey key, ModifyLiquidityParams params, bytes hookData) payable returns (int256)",
]);
