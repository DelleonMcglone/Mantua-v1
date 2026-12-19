/**
 * The on-chain half of the market lifecycle: creation via the MarketFactory
 * and settlement via the Resolver, signed with `MARKET_SIGNER_PRIVATE_KEY`
 * (the Resolver's authorised signer).
 *
 * Kept deliberately thin: everything decidable is decided in the pure
 * planners (`planMarkets`, `planResolution`) that already have their own
 * tests — this module only turns decisions into transactions. Every write
 * simulates first so a revert surfaces as a per-item failure instead of
 * burning gas, matching `executeResolution`'s isolation contract.
 */

import { resolveOperator } from "./operator-routing.ts";
import { allowSeederContracts, seederMayCall } from "./seeder-call-policy.ts";
import { positionKey, SEED_SALT, SEED_TICK, seederPositionLiquidity } from "./seeder-position.ts";
import { recordActivity } from "../activity.ts";
import { createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arc } from "../arc-chain.ts";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { env } from "../../env.ts";
import type { DB } from "../../db/client.ts";
import {
  agentWallets,
  marketPositions,
  markets as marketsSchema,
  resolutions,
} from "../../db/schema/index.ts";
import { logAudit } from "../audit.ts";
import { ARC_CHAIN_ID, type SupportedChainId } from "../chains.ts";
import { registerDynamicTargets } from "../circle/allowed-targets.ts";
import {
  awaitReceipt,
  createAgentContractExecution,
  executeAgentCalldata,
} from "../circle/execute.ts";
import { circleResolutionSubmitter } from "./circle-resolution-signer.ts";
import { type MarketWriter, circleMarketWriter, rawKeyMarketWriter } from "./market-writer.ts";
import {
  type FundingCandidate,
  type OpenResult,
  SEED_CEILING_FACTOR,
  type Ticket,
} from "../seeder-capital/engine.ts";
import { openSeederCapital } from "../seeder-capital/live.ts";
import { logger } from "../logger.ts";
import { getRpcClient } from "../rpc-client.ts";
import {
  redeemCalldata,
  redeemFunctionForOnchainState,
  settlementPriceFor,
} from "./market-redeem.ts";
import {
  ERC20_APPROVE_ABI,
  NO_PRICE_GUARD,
  SEEDER_ROUTER_ABI,
  seedPriceGuard,
  MARKETS_BY_CHAIN,
  MARKETS_PERIPHERY_BY_CHAIN,
  MARKET_ABI,
  MARKET_FACTORY_ABI,
  MARKET_SPLIT_ABI,
  POOL_MANAGER_INIT_ABI,
  REGISTRY_ABI,
  RESOLVER_CONTRACT_ABI,
  STATE_VIEW_ABI,
} from "../markets-contracts.ts";
import { DYNAMIC_MARKET_BY_CHAIN, POOL_SWAP_TEST_ABI } from "../v4-contracts.ts";
import { planMarketPool } from "./market-pool.ts";
import { assertUsdcCollateral } from "./market-trade-build.ts";
import { planRebandSwap } from "./reband.ts";
import type { PlannedMarket } from "./ingest.ts";
import type { ResolutionPlan, ResolutionSubmitter } from "./resolution.ts";

/** Null when no configured key derives to the chain's authorised operator —
 *  callers degrade to planning.
 *
 *  The key is routed by DERIVED ADDRESS, not blindly trusted: it signs only
 *  if it is the chain's Resolver-authorised operator
 *  (`DYNAMIC_MARKET_BY_CHAIN[chainId].operator`). This guard is
 *  load-bearing — a mispasted key is refused loudly instead of silently
 *  signing transactions the Resolver will reject. */
export function marketSignerWallet(chainId: SupportedChainId = ARC_CHAIN_ID) {
  const operator = DYNAMIC_MARKET_BY_CHAIN[chainId]?.operator.toLowerCase();
  if (!operator) return null;
  const key = env.MARKET_SIGNER_PRIVATE_KEY;
  if (key) {
    const account = privateKeyToAccount(key as `0x${string}`);
    if (account.address.toLowerCase() === operator) {
      return createWalletClient({ account, chain: arc, transport: http(env.ARC_RPC_URL) });
    }
  }
  logger.warn(
    { chainId, operator },
    "markets: no configured signer key derives to this chain's operator — degrading to planning",
  );
  return null;
}

/** The chain's markets/periphery/dynamic-market config, or throw. The
 *  Arc Mainnet deployment is pending (docs/tasks/v2-roadmap.md), so today
 *  this always throws and callers degrade to planning/read-only paths. */
function marketsCfg(chainId: SupportedChainId) {
  const markets = MARKETS_BY_CHAIN[chainId];
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !periphery || !dm) {
    throw new Error(`Sports markets are not deployed on chain ${String(chainId)}`);
  }
  const { poolSwapTest } = periphery;
  if (!poolSwapTest) {
    throw new Error(`Sports-market routers are not deployed on chain ${String(chainId)}`);
  }
  // C-004 — every seed/reclaim/reband leg splits, LPs, and merges the
  // deployment's collateral; refuse a deployment not denominated in the
  // chain's canonical USDC.
  assertUsdcCollateral(chainId, markets.collateral);
  return { markets, periphery: { ...periphery, poolSwapTest }, dm };
}

/** R-1 — the message when the seeder's owned liquidity router is missing. */
export const NO_SEEDER_ROUTER =
  "no owned liquidity router (R-1): the seeder never seeds through a public router";

/**
 * R-1 — the seeder's own liquidity router, or null. Seed liquidity goes
 * only through it: v4's PoolModifyLiquidityTest lets any caller withdraw
 * the positions it holds.
 */
export function seederLiquidityRouter(chainId: SupportedChainId): `0x${string}` | null {
  return MARKETS_PERIPHERY_BY_CHAIN[chainId]?.seederLiquidityRouter ?? null;
}

/**
 * The markets worth submitting: `createMarketIfAbsent` reverts StartInPast,
 * so games at/past kickoff are filtered here — they missed their window and
 * simply never get a market. Pure, for tests.
 */
export function creatableMarkets(
  planned: readonly PlannedMarket[],
  nowSeconds: number = Math.floor(Date.now() / 1000),
): PlannedMarket[] {
  return planned.filter((m) => m.kickoffTimestamp > nowSeconds);
}

export interface OnChainMarketDetail {
  marketId: `0x${string}`;
  providerEventId: string;
  outcomeIndex: number;
  marketAddress: `0x${string}`;
  yesToken: `0x${string}`;
  noToken: `0x${string}`;
  poolId: `0x${string}`;
  openingProbability: number;
  /**
   * Review F-2: the capital engine confirmed this market's seed. The row
   * does not exist yet when the engine settles, so the caller's upsert
   * writes `markets.funded_at` from this.
   */
  funded?: boolean;
}

export interface MarketCreationSummary {
  submitted: number;
  created: number;
  existed: number;
  skippedPastKickoff: number;
  poolsOpened: number;
  poolsSeeded: number;
  /** Every market this sweep touched, for DB persistence — the resolutions
   *  log FK-requires a markets row, so rows must exist before settlement. */
  details: OnChainMarketDetail[];
  failures: { marketId: string; error: string }[];
  /** D-189 — what the capital engine allowed this pass. */
  capital: {
    status: "open" | "busy" | "error" | "blocked";
    detail: string | null;
    funded: number;
    partial: number;
    unverified: number;
    refused: { gameKey: string; refusal: string; detail: string }[];
  };
}

/** Event and demand inputs to the funding order, per game. */
export interface FundingMeta {
  ranked: boolean;
  nationalBroadcast: boolean;
  /** Recent interest in the game (views, questions); 0 when unknown. */
  demand: number;
}

export interface CreationOptions {
  /** By providerEventId. Games without an entry score on league and time. */
  meta?: ReadonlyMap<string, FundingMeta>;
  /** Tests: the capital pass to use instead of the live one. */
  openCapital?: (seeder: `0x${string}`) => Promise<OpenResult>;
  /** Tests: the writer to use instead of the configured seeder. */
  writer?: MarketWriter | null;
}

/** Four-hour window mirrors the test harness; resolution can run later —
 *  the registry timestamp only drives the hook's near-resolution premium. */
const RESOLUTION_WINDOW_SECONDS = 4 * 3600;

/** Seed liquidity FULL-range (v4 min/max usable ticks at 60 spacing).
 *  A bounded band (±11520, p ≈ 0.09–0.91) made every quote that would push
 *  the price past the band revert `NotEnoughLiquidity` — on 1-USDC-deep
 *  pools that was any bet over ~$0.50. Full range means a quote
 *  always succeeds; a large bet pays visible slippage instead of erroring,
 *  which is the right failure mode for a thin book. */
/** Target pool liquidity per seed budget: the split burns half the budget
 *  into YES+NO, the LP leg pairs YES with the remaining USDC, and 1.8×
 *  headroom keeps the amounts affordable at any in-range opening price.
 *  (The previous seed/3 sizing used ~15% of what the budget could buy.) */
function seedTargetLiquidity(seed: bigint): bigint {
  return (seed * 9n) / 20n;
}

/** The pool liquidity a seed of `seed` targets (exported for readers that
 *  judge whether a pool is funded). */
export function seedTargetLiquidityFor(seed: bigint): bigint {
  return seedTargetLiquidity(seed);
}

/** D-189 — the most one seed can spend: its two approval ceilings, the
 *  split (2 × target) and the LP's USDC leg (2 × target). The engine
 *  reserves this much, so a commitment can never spend past its
 *  reservation. */
export function seedSpendCeiling(seed: bigint): bigint {
  return SEED_CEILING_FACTOR * seedTargetLiquidity(seed);
}

/** Whether the seeder's own position holds the liquidity its seed targets
 *  (review F-7: someone else's liquidity never counts). */
async function poolAtTarget(
  poolId: `0x${string}`,
  seed: bigint,
  chainId: SupportedChainId,
): Promise<boolean> {
  return (await seederPositionLiquidity(poolId, chainId)) >= seedTargetLiquidity(seed);
}

/** A writer that remembers every hash it sent, for the capital record. */
function trackingWriter(inner: MarketWriter): { writer: MarketWriter; hashes: string[] } {
  const hashes: string[] = [];
  return {
    hashes,
    writer: {
      address: inner.address,
      kind: inner.kind,
      async send(call) {
        const hash = await inner.send(call);
        hashes.push(hash);
        return hash;
      },
    },
  };
}

/** The raw-key writer over a signer wallet: simulate from its account,
 *  write, wait for the receipt (the pre-separation behaviour). */
export function rawWriterFor(
  wallet: NonNullable<ReturnType<typeof marketSignerWallet>>,
  chainId: SupportedChainId,
): MarketWriter {
  const client = getRpcClient(chainId);
  return rawKeyMarketWriter({
    address: wallet.account.address,
    simulate: async (call) => {
      const { request } = await client.simulateContract({
        account: wallet.account,
        address: call.address,
        abi: call.abi as never,
        functionName: call.functionName,
        args: call.args as never,
      });
      return request;
    },
    write: (request) => wallet.writeContract(request as never),
    waitForReceipt: async (hash) => {
      // Review F-13: a mined but reverted transaction is a failure.
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`transaction reverted: ${hash}`);
    },
  });
}

/** How long one seeder call waits for its Circle receipt. */
const CIRCLE_SEEDER_RECEIPT_MS = 90_000;

/**
 * Threat model step 4 (owner, 2026-12-16) — the writer for market
 * creation, pool registration and opening, seeding, reband and reclaim.
 * The Circle seeder wallet when SEEDER_WALLET_ID and SEEDER_ADDRESS are
 * set (it must also be the MarketStateRegistry operator: registerPool is
 * operator-only); otherwise the raw MARKET_SIGNER_PRIVATE_KEY, as before;
 * null when neither is available.
 *
 * The Circle seeder calls only the markets contracts: the static allowlist
 * (factory, collateral, periphery), this chain's registry, PoolManager and
 * hook, and Market / outcome-token addresses this module read from the
 * factory on chain (`allowSeederTargets`).
 */
export function seederWriter(chainId: SupportedChainId = ARC_CHAIN_ID): MarketWriter | null {
  const walletId = env.SEEDER_WALLET_ID;
  const address = env.SEEDER_ADDRESS as `0x${string}` | undefined;
  if (walletId && address) {
    const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
    if (!dm) return null;
    const client = getRpcClient(chainId);
    return circleMarketWriter({
      address,
      // Review F-15: the seeder's own address + function list.
      allowTarget: (_a, call) => seederMayCall(chainId, call),
      simulate: async (call) => {
        await client.simulateContract({
          account: address,
          address: call.address,
          abi: call.abi as never,
          functionName: call.functionName,
          args: call.args as never,
        });
      },
      create: (to, callData) =>
        createAgentContractExecution({ walletId, to, callData, role: "seeder" }),
      awaitReceipt: (id) =>
        awaitReceipt(id, { timeoutMs: CIRCLE_SEEDER_RECEIPT_MS, role: "seeder" }),
    });
  }
  const wallet = marketSignerWallet(chainId);
  return wallet ? rawWriterFor(wallet, chainId) : null;
}

/** Contract addresses the seeder may call: from this chain's config, or
 *  read from our factory on chain. Never from user input. */
function allowSeederTargets(
  addrs: readonly (string | null | undefined)[],
  chainId: SupportedChainId = ARC_CHAIN_ID,
): void {
  registerDynamicTargets(addrs);
  allowSeederContracts(chainId, addrs);
}

/**
 * Threat model step 3 (owner, 2026-12-16) — the MarketStateRegistry
 * keeper's own key (KEEPER_PRIVATE_KEY, Vercel sensitive). It can only
 * write the three keeper fields. Unset → the raw MARKET_SIGNER key, as
 * before. The keeper run checks the registry's on-chain keeper() before
 * writing, so a key that is not the keeper writes nothing.
 */
export function keeperWallet(chainId: SupportedChainId = ARC_CHAIN_ID) {
  const key = env.KEEPER_PRIVATE_KEY;
  if (!key) return marketSignerWallet(chainId);
  if (!DYNAMIC_MARKET_BY_CHAIN[chainId]) return null;
  return createWalletClient({
    account: privateKeyToAccount(key as `0x${string}`),
    chain: arc,
    transport: http(env.ARC_RPC_URL),
  });
}

/**
 * Seed a freshly opened pool with a sliver of protocol liquidity so the
 * market is actually tradeable at its opening odds — a pool with a price
 * but no liquidity fills nothing. The signer splits MARKET_SEED_USDC into
 * a full YES/NO set and LPs the YES side with USDC across a wide range.
 * L = seed/3 keeps the worst-case single-sided requirement under the
 * split amount at any clamped opening probability. Idempotent by the
 * liquidity check: already-seeded pools are skipped.
 */
async function seedPoolLiquidity(
  writer: MarketWriter,
  marketAddress: `0x${string}`,
  plan: ReturnType<typeof planMarketPool>,
  chainId: SupportedChainId,
  seedRaw: bigint = BigInt(env.MARKET_SEED_USDC),
): Promise<boolean> {
  const seed = seedRaw;
  if (seed === 0n) return false;
  // Fail closed before any spend (review F-18).
  const lpRouter = seederLiquidityRouter(chainId);
  if (!lpRouter) throw new Error(NO_SEEDER_ROUTER);
  const cfg = marketsCfg(chainId);

  // Review F-7: the seeder's own position, not the pool's total.
  const liquidity = await seederPositionLiquidity(plan.poolId, chainId);
  // Heal to target, don't just fire once: a pool seeded under an older
  // (thinner) sizing, or while the signer was short, deepens on the next
  // sweep instead of being skipped forever.
  const target = seedTargetLiquidity(seed);
  if (liquidity >= target) return false;
  const delta = target - liquidity;
  // The split burns `splitAmount` USDC into YES+NO; the LP leg then needs
  // up to ~1.8× `delta` of each side at in-range extremes, which
  // `splitAmount = 2×delta ≥ 1.8×delta` affords with margin.
  const splitAmount = delta * 2n;

  const approveThenCall = async (token: `0x${string}`, spender: `0x${string}`, amount: bigint) => {
    await writer.send({
      address: token,
      abi: ERC20_APPROVE_ABI,
      functionName: "approve",
      args: [spender, amount],
    });
  };

  // 1. Split USDC into YES + NO (NO stays with the signer; only the
  //    YES/USDC pool exists — DM-101's complementary market covers NO).
  await approveThenCall(cfg.markets.collateral, marketAddress, splitAmount);
  await writer.send({
    address: marketAddress,
    abi: MARKET_SPLIT_ABI,
    functionName: "split",
    args: [splitAmount],
  });

  // 2. LP: approve both sides to the seeder's own router and add (R-1).
  const yesToken = plan.yesIsToken0 ? plan.key.currency0 : plan.key.currency1;
  await approveThenCall(yesToken, lpRouter, splitAmount);
  await approveThenCall(cfg.markets.collateral, lpRouter, splitAmount);
  await writer.send({
    address: lpRouter,
    abi: SEEDER_ROUTER_ABI,
    functionName: "modifyLiquidity",
    args: [
      plan.key,
      {
        tickLower: -SEED_TICK,
        tickUpper: SEED_TICK,
        liquidityDelta: delta,
        salt: `0x${"00".repeat(32)}`,
      },
      "0x",
      // Review F-1: the router opens or re-centres an empty pool at the
      // planned price inside the same unlock, and refuses the add outside
      // ±1% of it, so a price pushed before the seed cannot be traded back.
      seedPriceGuard(plan.sqrtPriceX96),
    ],
  });
  return true;
}

/**
 * B1-009 — open the market's YES/USDC pool at the provider's implied
 * probability. Idempotent: an already-registered pool is skipped, an
 * already-initialized pool surfaces as a simulate revert and is treated as
 * done. Register-then-initialize order matters — the hook's beforeInitialize
 * consults the registry.
 */
async function bootstrapMarketPool(
  writer: MarketWriter,
  marketAddress: `0x${string}`,
  m: PlannedMarket,
  chainId: SupportedChainId,
): Promise<{
  opened: boolean;
  plan: ReturnType<typeof planMarketPool>;
  yesToken: `0x${string}`;
  noToken: `0x${string}`;
}> {
  const cfg = marketsCfg(chainId);
  const client = getRpcClient(chainId);
  const yesToken = await client.readContract({
    address: marketAddress,
    abi: MARKET_ABI,
    functionName: "yesToken",
  });
  const noToken = await client.readContract({
    address: marketAddress,
    abi: MARKET_ABI,
    functionName: "noToken",
  });
  allowSeederTargets([yesToken, noToken], chainId);
  const plan = planMarketPool(yesToken, cfg.markets.collateral, cfg.dm.hook, m.openingProbability);

  const registered = await client.readContract({
    address: cfg.dm.registry,
    abi: REGISTRY_ABI,
    functionName: "isRegistered",
    args: [plan.poolId],
  });
  if (!registered) {
    // Review F-17 / D-5: through the recovery contract while it holds the
    // seat, read from the chain.
    const { writeTarget } = await resolveOperator(client, cfg.dm);
    await writer.send({
      address: writeTarget,
      abi: REGISTRY_ABI,
      functionName: "registerPool",
      args: [
        plan.poolId,
        BigInt(m.kickoffTimestamp),
        BigInt(m.kickoffTimestamp + RESOLUTION_WINDOW_SECONDS),
        plan.yesIsToken0,
        6,
        // D-105 season switch — once-only, from the league calendar (H-010).
        m.playoffs,
      ],
    });
  }

  try {
    await writer.send({
      address: cfg.dm.poolManager,
      abi: POOL_MANAGER_INIT_ABI,
      functionName: "initialize",
      args: [plan.key, plan.sqrtPriceX96],
    });
    logger.info(
      { marketId: m.marketId, poolId: plan.poolId, probability: m.openingProbability },
      "markets: pool opened at implied probability",
    );
    return { opened: true, plan, yesToken, noToken };
  } catch {
    // Already initialized — a previous half-completed run; done is done.
    return { opened: false, plan, yesToken, noToken };
  }
}

/**
 * Idempotent on-chain sweep: one `createMarketIfAbsent` per planned market,
 * under the seeder capital engine (D-189). Nothing is created that the
 * engine has not first reserved capital for: games are ordered by
 * priority, every market of a game is reserved before any transaction
 * (a game opens whole or not at all), and each market is settled from the
 * balance and pool the chain then shows. A market whose pool did not reach
 * its seed target stays unfunded (`markets.funded_at` null) and is not
 * tradable; a later pass tops it up.
 */
export async function createMarketsOnChain(
  planned: readonly PlannedMarket[],
  chainId: SupportedChainId = ARC_CHAIN_ID,
  /** Task 072 — combo pools seed from their own budget (COMBO_SEED_USDC). */
  seedRaw?: bigint,
  opts: CreationOptions = {},
): Promise<MarketCreationSummary | null> {
  const writer = opts.writer !== undefined ? opts.writer : seederWriter(chainId);
  if (!writer) return null;
  const cfg = marketsCfg(chainId);
  const client = getRpcClient(chainId);
  const seed = seedRaw ?? BigInt(env.MARKET_SEED_USDC);

  const now = Math.floor(Date.now() / 1000);
  const todo = creatableMarkets(planned, now);
  const summary: MarketCreationSummary = {
    submitted: 0,
    created: 0,
    existed: 0,
    skippedPastKickoff: planned.length - todo.length,
    poolsOpened: 0,
    poolsSeeded: 0,
    details: [],
    failures: [],
    capital: { status: "open", detail: null, funded: 0, partial: 0, unverified: 0, refused: [] },
  };
  if (todo.length === 0) return summary;
  // R-1: refuse before any market is created or capital reserved.
  if (!seederLiquidityRouter(chainId)) {
    summary.capital.status = "blocked";
    summary.capital.detail = NO_SEEDER_ROUTER;
    return summary;
  }
  if (seed <= 0n) {
    summary.capital.status = "blocked";
    summary.capital.detail = "the seed amount is 0: no market is created without funding";
    return summary;
  }

  const opened = await (opts.openCapital ?? ((a) => openSeederCapital(chainId, a)))(writer.address);
  if (opened.kind !== "open") {
    summary.capital.status = opened.kind;
    summary.capital.detail =
      opened.kind === "error" ? opened.reason : "another job holds the seeder's capital lease";
    return summary;
  }
  const pass = opened.pass;
  try {
    const blocked = pass.blockedReason();
    if (blocked) {
      summary.capital.status = "blocked";
      summary.capital.detail = blocked;
      return summary;
    }
    const ceiling = seedSpendCeiling(seed);
    const games = new Map<string, PlannedMarket[]>();
    for (const m of todo) {
      const list = games.get(m.providerEventId) ?? [];
      list.push(m);
      games.set(m.providerEventId, list);
    }
    const candidates: FundingCandidate[] = [...games].map(([gameKey, ms]) => {
      const first = ms[0];
      const meta = opts.meta?.get(gameKey);
      return {
        gameKey,
        leagueId: first.league,
        marketIds: ms.map((m) => m.marketId),
        startsAtSeconds: first.kickoffTimestamp,
        ranked: meta?.ranked ?? false,
        nationalBroadcast: meta?.nationalBroadcast ?? false,
        demand: meta?.demand ?? 0,
      };
    });
    const plan = pass.plan(candidates, ceiling);
    for (const r of plan.refused) {
      summary.capital.refused.push({
        gameKey: r.candidate.gameKey,
        refusal: r.refusal,
        detail: r.detail,
      });
    }

    for (const { candidate } of plan.funded) {
      const ms = games.get(candidate.gameKey) ?? [];
      // Reserve the whole game first.
      const work: { m: PlannedMarket; ticket: Ticket }[] = [];
      let refused: string | null = null;
      for (const m of ms) {
        const status = await pass.marketStatus(m.marketId);
        if (status === "funded") continue;
        if (status === "inflight") {
          refused = "unreconciled: a commitment for this market is in flight";
          break;
        }
        const r = await pass.reserve({
          marketId: m.marketId,
          kind: status === "partial" ? "topup" : "seed",
          amountRaw: ceiling,
          leagueId: m.league,
          // Review F-10: combos count against their own allocation.
          scope: m.marketType === "combo" ? "combo" : "standard",
        });
        if (r.kind === "skip") continue;
        if (r.kind === "refused") {
          refused = `${r.refusal}: ${r.detail}`;
          break;
        }
        work.push({ m, ticket: r.ticket });
      }
      if (refused !== null) {
        for (const w of work)
          await pass.release(w.ticket, "another market of the game was refused");
        summary.capital.refused.push({
          gameKey: candidate.gameKey,
          refusal: refused.split(":")[0] ?? "refused",
          detail: refused,
        });
        continue;
      }

      for (const { m, ticket: reserved } of work) {
        // R-3: measure this market from the balance just before its own sends.
        const ticket = await pass.begin(reserved);
        if (ticket === null) {
          await pass.release(reserved, "balance unverified before the work");
          summary.capital.refused.push({
            gameKey: candidate.gameKey,
            refusal: "balance_unverified",
            detail: `${m.marketId}: balance unverified before the work`,
          });
          continue;
        }
        const tracked = trackingWriter(writer);
        let error: unknown = undefined;
        // A holder: assigned inside the work closure below.
        const out: { detail: OnChainMarketDetail | null } = { detail: null };
        let funded = false;
        let poolId: string | null = null;
        try {
          await (async (writer: MarketWriter) => {
            let marketAddress = await client.readContract({
              address: cfg.markets.factory,
              abi: MARKET_FACTORY_ABI,
              functionName: "marketOf",
              args: [m.marketId],
            });
            if (marketAddress !== "0x0000000000000000000000000000000000000000") {
              summary.existed += 1;
            } else {
              const txHash = await writer.send({
                address: cfg.markets.factory,
                abi: MARKET_FACTORY_ABI,
                functionName: "createMarketIfAbsent",
                args: [m.marketId, BigInt(m.kickoffTimestamp), m.label],
              });
              marketAddress = await client.readContract({
                address: cfg.markets.factory,
                abi: MARKET_FACTORY_ABI,
                functionName: "marketOf",
                args: [m.marketId],
              });
              summary.submitted += 1;
              summary.created += 1;
              logger.info(
                { marketId: m.marketId, label: m.label, txHash },
                "markets: created on-chain",
              );
            }
            // Pool bootstrap + seed run for existing markets too — a
            // half-completed earlier sweep heals on the next tick.
            allowSeederTargets([marketAddress], chainId);
            const boot = await bootstrapMarketPool(writer, marketAddress, m, chainId);
            if (boot.opened) summary.poolsOpened += 1;
            poolId = boot.plan.poolId;
            if (await seedPoolLiquidity(writer, marketAddress, boot.plan, chainId, seed)) {
              summary.poolsSeeded += 1;
            }
            funded = await poolAtTarget(boot.plan.poolId, seed, chainId);
            out.detail = {
              marketId: m.marketId,
              providerEventId: m.providerEventId,
              outcomeIndex: m.outcomeIndex,
              marketAddress,
              yesToken: boot.yesToken,
              noToken: boot.noToken,
              poolId: boot.plan.poolId,
              openingProbability: m.openingProbability,
            };
          })(tracked.writer);
        } catch (err) {
          error = err;
          summary.failures.push({
            marketId: m.marketId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        const outcome = await pass.settle(ticket, {
          txHashes: tracked.hashes,
          poolFunded: funded,
          poolId,
          ...(error === undefined ? {} : { error }),
        });
        if (outcome === "funded") summary.capital.funded += 1;
        else if (outcome === "partial") summary.capital.partial += 1;
        else if (outcome === "unverified") summary.capital.unverified += 1;
        if (out.detail) summary.details.push({ ...out.detail, funded: outcome === "funded" });
      }
    }
  } finally {
    await pass.close();
  }
  return summary;
}

/**
 * The live `ResolutionSubmitter` against the deployed Resolver, or null
 * without a signer. Freeze treats a revert as "already done" per the port's
 * contract (idempotent sweep); resolve/void simulate first so a revert is a
 * clean per-market failure for `executeResolution` to isolate.
 */
export function liveResolutionSubmitter(
  chainId: SupportedChainId = ARC_CHAIN_ID,
): ResolutionSubmitter | null {
  // D-187: with the Circle settlement wallet configured, settlement is
  // signed there and never by the raw key, even when that key is set.
  const circle = circleSettlementSubmitter(chainId);
  if (circle) return circle;
  const wallet = marketSignerWallet(chainId);
  if (!wallet) return null;
  const cfg = marketsCfg(chainId);
  const writer = rawWriterFor(wallet, chainId);

  const write = async (
    functionName: "freeze" | "resolve" | "voidMarket",
    args: readonly unknown[],
  ): Promise<string> => {
    const txHash = await writer.send({
      address: cfg.markets.resolver,
      abi: RESOLVER_CONTRACT_ABI,
      functionName,
      // viem's tuple-typed args don't unify across the three overloads here.
      args: args,
    });
    return txHash;
  };

  return {
    signerAddress: () => wallet.account.address,
    async freeze(marketId) {
      try {
        return await write("freeze", [marketId]);
      } catch {
        // Already frozen / not yet due / already resolved — the sweep is
        // idempotent and a no-op freeze is success, not an error.
        return null;
      }
    },
    // S-025: the only argument `resolve` accepts is a ResolutionAuthorization
    // minted by `assertResolutionCriteria` — this call site cannot be reached
    // without the criteria gate having passed.
    resolve: (auth) => write("resolve", [auth.marketId, auth.outcome]),
    void: (marketId) => write("voidMarket", [marketId]),
  };
}

const RESOLVER_SIGNER_ABI = parseAbi(["function signer() view returns (address)"]);

/** How long a settlement call waits for its Circle receipt. */
const CIRCLE_SETTLEMENT_RECEIPT_MS = 90_000;

/**
 * D-187 — the Circle-signed submitter, or null when the Circle settlement
 * wallet is not configured (RESOLUTION_SIGNER_WALLET_ID and
 * RESOLUTION_SIGNER_ADDRESS) or the chain has no Resolver.
 */
export function circleSettlementSubmitter(
  chainId: SupportedChainId = ARC_CHAIN_ID,
): ResolutionSubmitter | null {
  const walletId = env.RESOLUTION_SIGNER_WALLET_ID;
  const address = env.RESOLUTION_SIGNER_ADDRESS as `0x${string}` | undefined;
  const resolver = MARKETS_BY_CHAIN[chainId]?.resolver;
  if (!walletId || !address || !resolver) return null;
  const client = getRpcClient(chainId);
  return circleResolutionSubmitter({
    address,
    resolver,
    readSigner: () =>
      client.readContract({ address: resolver, abi: RESOLVER_SIGNER_ABI, functionName: "signer" }),
    simulate: async (functionName, args) => {
      await client.simulateContract({
        account: address,
        address: resolver,
        abi: RESOLVER_CONTRACT_ABI,
        functionName,
        args: args as never,
      });
    },
    create: (to, callData) =>
      createAgentContractExecution({ walletId, to, callData, role: "resolution" }),
    awaitReceipt: (id) =>
      awaitReceipt(id, { timeoutMs: CIRCLE_SETTLEMENT_RECEIPT_MS, role: "resolution" }),
  });
}

/**
 * Restrict a resolution plan to markets that exist on-chain. Games finished
 * before market creation went live (or whose creation failed) plan resolves
 * for markets that were never minted; submitting those burns an RPC
 * simulation per market per tick and reports as failures. `marketOf` reads
 * batch through the client's multicall, so this is one call, not N.
 */

// ─── Liquidity recycling (settled-market sweeper) ────────────────────────

/** The tick ranges seeds have ever been placed at, newest first: full-range
 *  (current sizing) and the legacy ±11520 band. A pool can hold a position
 *  at each (band seed + full-range top-up), so reclaim checks both. */
const SEED_RANGES: readonly number[] = [887_220, 11_520];

const ERC20_BALANCE_OF_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

export interface ReclaimCandidate {
  marketId: string;
  yesToken: string | null;
  noToken: string | null;
}

export interface ReclaimSummary {
  scanned: number;
  liquidityWithdrawn: number;
  redeemed: number;
  skippedActive: number;
  failures: { marketId: string; error: string }[];
  /** D-189 — the capital pass: "open", or why reclaim waited this tick. */
  capital?: string;
}

/**
 * Recycle the signer's capital out of finished markets: withdraw the seed
 * LP positions, then redeem the signer's outcome tokens for USDC
 * (`redeem` on RESOLVED/SETTLED, `redeemInvalid` on INVALID). Runs before
 * the day's seeding so yesterday's float funds today's books instead of
 * fresh treasury top-ups.
 *
 * Idempotent by on-chain state: a reclaimed market has zero position
 * liquidity and zero signer token balances, so re-scanning it costs only
 * reads. OPEN/FROZEN markets are skipped — their capital is still working.
 */
export async function reclaimSettledMarkets(
  candidates: readonly ReclaimCandidate[],
  chainId: SupportedChainId = ARC_CHAIN_ID,
  openCapital?: (seeder: `0x${string}`) => Promise<OpenResult>,
): Promise<ReclaimSummary | null> {
  const writer = seederWriter(chainId);
  if (!writer) return null;
  const cfg = marketsCfg(chainId);
  const client = getRpcClient(chainId);
  // R-1: seeds live in the seeder's own router; nothing to reclaim without it.
  const lpRouter = seederLiquidityRouter(chainId);
  if (!lpRouter) return null;
  const signer = writer.address;

  const summary: ReclaimSummary = {
    scanned: 0,
    liquidityWithdrawn: 0,
    redeemed: 0,
    skippedActive: 0,
    failures: [],
    capital: "open",
  };

  // D-189 — reclaim only returns capital, so it runs while the engine is
  // paused or not activated; it still takes the capital lease, so its
  // balance measurements are never mixed with another job's spending.
  const opened = await (openCapital ?? ((a) => openSeederCapital(chainId, a)))(signer);
  if (opened.kind !== "open") {
    summary.capital = opened.kind === "error" ? `error: ${opened.reason}` : "busy";
    return summary;
  }
  const pass = opened.pass;
  try {
    for (const m of candidates) {
      summary.scanned += 1;
      // A holder: the first send (inside the writer) records the balance.
      const measure: { before: bigint | null | undefined } = { before: undefined };
      let failure: string | null = null;
      const measured: MarketWriter = {
        address: writer.address,
        kind: writer.kind,
        async send(call) {
          if (measure.before === undefined) measure.before = await pass.balance();
          return writer.send(call);
        },
      };
      try {
        const market = await client.readContract({
          address: cfg.markets.factory,
          abi: MARKET_FACTORY_ABI,
          functionName: "marketOf",
          args: [m.marketId as `0x${string}`],
        });
        if (market === "0x0000000000000000000000000000000000000000") continue;
        allowSeederTargets([market], chainId);
        const state = await client.readContract({
          address: market,
          abi: MARKET_ABI,
          functionName: "state",
        });
        // Market.State: 0 OPEN, 1 FROZEN, 2 RESOLVED, 3 SETTLED, 4 INVALID.
        if (state === 0 || state === 1) {
          summary.skippedActive += 1;
          continue;
        }
        const yesToken = (m.yesToken ??
          (await client.readContract({
            address: market,
            abi: MARKET_ABI,
            functionName: "yesToken",
          }))) as `0x${string}`;
        allowSeederTargets([yesToken], chainId);
        const plan = planMarketPool(yesToken, cfg.markets.collateral, cfg.dm.hook, 0.5);

        for (const range of SEED_RANGES) {
          const positionLiquidity = await client.readContract({
            address: cfg.periphery.stateView,
            abi: STATE_VIEW_ABI,
            functionName: "getPositionLiquidity",
            args: [plan.poolId, positionKey(lpRouter, -range, range)],
          });
          if (positionLiquidity === 0n) continue;
          await measured.send({
            address: lpRouter,
            abi: SEEDER_ROUTER_ABI,
            functionName: "modifyLiquidity",
            args: [
              plan.key,
              {
                tickLower: -range,
                tickUpper: range,
                liquidityDelta: -positionLiquidity,
                salt: SEED_SALT,
              },
              "0x",
              NO_PRICE_GUARD,
            ],
          });
          summary.liquidityWithdrawn += 1;
        }

        // Redeem whatever outcome tokens the signer now holds. redeem()
        // reverts NothingToRedeem on a zero balance, so gate on balances.
        const noToken = (m.noToken ??
          (await client.readContract({
            address: market,
            abi: MARKET_ABI,
            functionName: "noToken",
          }))) as `0x${string}`;
        const [yesBal, noBal] = await Promise.all(
          [yesToken, noToken].map((t) =>
            client.readContract({
              address: t,
              abi: ERC20_BALANCE_OF_ABI,
              functionName: "balanceOf",
              args: [signer],
            }),
          ),
        );
        const fn = state === 4 ? "redeemInvalid" : "redeem";
        if (yesBal > 0n || noBal > 0n) {
          try {
            await measured.send({
              address: market,
              abi: MARKET_ABI,
              functionName: fn,
            });
            summary.redeemed += 1;
          } catch (err) {
            // Holding only the losing side is normal — nothing to redeem.
            // Review F-12: any other failure is a failed reclaim.
            if (!isNothingToRedeem(err)) throw err;
          }
        }
      } catch (err) {
        failure = err instanceof Error ? err.message : String(err);
        summary.failures.push({ marketId: m.marketId, error: failure });
      }
      const before = measure.before;
      if (before !== undefined) {
        const after = await pass.balance();
        const returned = before !== null && after !== null ? after - before : null;
        // Review F-12: a reclaim that failed part way stays open, with what
        // came back recorded, so the next pass finishes it.
        if (failure === null) await pass.reclaimed(m.marketId, returned);
        else await pass.reclaimIncomplete(m.marketId, returned, failure);
      }
    }
  } finally {
    await pass.close();
  }
  if (summary.liquidityWithdrawn > 0 || summary.redeemed > 0) {
    logger.info({ chainId, ...summary }, "markets: reclaimed settled-market capital");
  }
  return summary;
}

// ─── Re-banding (open-market price-band sweeper) ─────────────────────────

/** Per-market spend ceiling per tick. A pathologically deep book (someone
 *  LP'd big against the seed) must not drain the whole signer float on one
 *  market — the price limit makes a partial re-band safe, and the next tick
 *  continues the walk. */
const REBAND_MAX_INPUT_PER_MARKET = 50_000_000n; // 50 USDC

export interface RebandSummary {
  scanned: number;
  /** Overpriced pools sold back down toward REBAND_HIGH_TARGET. */
  soldDown: number;
  /** Underpriced pools bought back up toward REBAND_LOW_TARGET. */
  boughtUp: number;
  /** Markets where leftover YES+NO sets were merged back to USDC. */
  merged: number;
  skippedInBand: number;
  skippedNoBudget: number;
  failures: { marketId: string; error: string }[];
  /** D-189 — the capital pass: "open", or why re-banding waited. */
  capital?: string;
  /** Re-bands the capital engine refused, with the reason. */
  refused?: { marketId: string; refusal: string; detail: string }[];
}

/**
 * Push OPEN markets whose pool price escaped the [0, 1] YES-price band back
 * inside it (see reband.ts for why nothing else will). The signer plays the
 * riskless arb both directions:
 *
 *  - above the band: split USDC 1 → 1 YES + 1 NO, sell YES into the pool
 *    with the swap's price limit pinned at the target — every YES sells at
 *    ≥ ~0.99 while the retained NO stays fully collateralised, so proceeds
 *    exceed the split cost. Unsold YES merges back with NO to USDC.
 *  - below the band: buy YES at ≤ ~0.02, then merge it with whatever NO
 *    inventory earlier splits left behind.
 *
 * Same contract as `createMarketsOnChain`: simulate-first, per-market
 * failure isolation, idempotent by on-chain state (an in-band pool costs
 * only reads). Spend is capped by the signer's live USDC balance and a
 * per-market ceiling.
 */
export async function rebandOpenMarkets(
  candidates: readonly ReclaimCandidate[],
  chainId: SupportedChainId = ARC_CHAIN_ID,
  openCapital?: (seeder: `0x${string}`) => Promise<OpenResult>,
): Promise<RebandSummary | null> {
  const writer = seederWriter(chainId);
  if (!writer) return null;
  const cfg = marketsCfg(chainId);
  const client = getRpcClient(chainId);
  const signer = writer.address;

  const summary: RebandSummary = {
    scanned: 0,
    soldDown: 0,
    boughtUp: 0,
    merged: 0,
    skippedInBand: 0,
    skippedNoBudget: 0,
    failures: [],
    capital: "open",
    refused: [],
  };
  if (candidates.length === 0) return summary;

  // D-189 — re-banding spends the seeder's USDC: it runs only under an
  // open, unblocked capital pass, and each market's spend is reserved.
  const opened = await (openCapital ?? ((a) => openSeederCapital(chainId, a)))(signer);
  if (opened.kind !== "open") {
    summary.capital = opened.kind === "error" ? `error: ${opened.reason}` : "busy";
    return summary;
  }
  const pass = opened.pass;
  const blocked = pass.blockedReason();
  if (blocked) {
    summary.capital = `blocked: ${blocked}`;
    await pass.close();
    return summary;
  }
  let sender: MarketWriter = writer;

  const approveThenWait = async (token: `0x${string}`, spender: `0x${string}`, amount: bigint) => {
    await sender.send({
      address: token,
      abi: ERC20_APPROVE_ABI,
      functionName: "approve",
      args: [spender, amount],
    });
  };
  const balanceOf = (token: `0x${string}`) =>
    client.readContract({
      address: token,
      abi: ERC20_BALANCE_OF_ABI,
      functionName: "balanceOf",
      args: [signer],
    });

  for (const m of candidates) {
    summary.scanned += 1;
    try {
      const market = await client.readContract({
        address: cfg.markets.factory,
        abi: MARKET_FACTORY_ABI,
        functionName: "marketOf",
        args: [m.marketId as `0x${string}`],
      });
      if (market === "0x0000000000000000000000000000000000000000") continue;
      allowSeederTargets([market], chainId);
      const state = await client.readContract({
        address: market,
        abi: MARKET_ABI,
        functionName: "state",
      });
      if (state !== 0) continue; // only OPEN books trade — nothing to re-band

      const yesToken = (m.yesToken ??
        (await client.readContract({
          address: market,
          abi: MARKET_ABI,
          functionName: "yesToken",
        }))) as `0x${string}`;
      allowSeederTargets([yesToken], chainId);
      const plan = planMarketPool(yesToken, cfg.markets.collateral, cfg.dm.hook, 0.5);
      const [sqrtPriceX96] = await client.readContract({
        address: cfg.periphery.stateView,
        abi: STATE_VIEW_ABI,
        functionName: "getSlot0",
        args: [plan.poolId],
      });
      const liquidity = await client.readContract({
        address: cfg.periphery.stateView,
        abi: STATE_VIEW_ABI,
        functionName: "getLiquidity",
        args: [plan.poolId],
      });
      const swap = planRebandSwap({ sqrtPriceX96, liquidity, yesIsToken0: plan.yesIsToken0 });
      if (!swap) {
        summary.skippedInBand += 1;
        continue;
      }

      const usdcBalance = await balanceOf(cfg.markets.collateral);
      const cap =
        swap.maxInput < REBAND_MAX_INPUT_PER_MARKET ? swap.maxInput : REBAND_MAX_INPUT_PER_MARKET;
      const amountIn = cap < usdcBalance ? cap : usdcBalance;
      if (amountIn === 0n) {
        summary.skippedNoBudget += 1;
        continue;
      }
      const reserved = await pass.reserve({
        marketId: m.marketId,
        kind: "reband",
        amountRaw: amountIn,
      });
      if (reserved.kind !== "ticket") {
        summary.skippedNoBudget += 1;
        summary.refused?.push({
          marketId: m.marketId,
          refusal: reserved.kind === "refused" ? reserved.refusal : "skip",
          detail: reserved.kind === "refused" ? reserved.detail : reserved.reason,
        });
        continue;
      }
      const tracked = trackingWriter(writer);
      sender = tracked.writer;
      let workError: unknown = undefined;
      try {
        if (swap.inputIsYes) {
          // Sell leg: split USDC into amountIn YES + NO, then sell the YES.
          await approveThenWait(cfg.markets.collateral, market, amountIn);
          await sender.send({
            address: market,
            abi: MARKET_SPLIT_ABI,
            functionName: "split",
            args: [amountIn],
          });
          await approveThenWait(yesToken, cfg.periphery.poolSwapTest, amountIn);
        } else {
          // Buy leg: spend USDC directly.
          await approveThenWait(cfg.markets.collateral, cfg.periphery.poolSwapTest, amountIn);
        }

        // Exact-input swap with the limit at the target: the pool walks to
        // the band edge and stops; surplus input simply goes unspent.
        await sender.send({
          address: cfg.periphery.poolSwapTest,
          abi: POOL_SWAP_TEST_ABI,
          functionName: "swap",
          args: [
            plan.key,
            {
              zeroForOne: swap.zeroForOne,
              amountSpecified: -amountIn,
              sqrtPriceLimitX96: swap.sqrtPriceLimitX96,
            },
            { takeClaims: false, settleUsingBurn: false },
            "0x",
          ],
        });
        if (swap.inputIsYes) summary.soldDown += 1;
        else summary.boughtUp += 1;

        // Merge whatever full YES+NO sets the signer now holds back to USDC:
        // unsold split surplus on the sell leg, bought YES against prior NO
        // inventory on the buy leg. No approval — merge burns directly.
        const noToken = (m.noToken ??
          (await client.readContract({
            address: market,
            abi: MARKET_ABI,
            functionName: "noToken",
          }))) as `0x${string}`;
        const [yesBal, noBal] = await Promise.all([balanceOf(yesToken), balanceOf(noToken)]);
        const mergeable = yesBal < noBal ? yesBal : noBal;
        if (mergeable > 0n) {
          await sender.send({
            address: market,
            abi: MARKET_SPLIT_ABI,
            functionName: "merge",
            args: [mergeable],
          });
          summary.merged += 1;
        }
        logger.info(
          {
            chainId,
            marketId: m.marketId,
            action: swap.action,
            amountIn: amountIn.toString(),
            merged: mergeable.toString(),
          },
          "markets: re-banded out-of-band pool",
        );
      } catch (err) {
        workError = err;
        throw err;
      } finally {
        sender = writer;
        await pass.settle(reserved.ticket, {
          txHashes: tracked.hashes,
          ...(workError === undefined ? {} : { error: workError }),
        });
      }
    } catch (err) {
      summary.failures.push({
        marketId: m.marketId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await pass.close();
  return summary;
}

// ─── P-006: automatic position settlement (post-resolution sweep) ────────

/** A position row as the settlement planner sees it (store supplies rows). */
export interface SettleablePositionRow {
  id: string;
  marketId: string;
  walletAddress: string;
  /** yes | no */
  side: string;
  /** The market's DB state: RESOLVED | SETTLED | INVALID (pre-filtered). */
  state: string;
  redeemedAt: Date | null;
}

export interface PositionSettlementPlan {
  /** Rows to stamp settled, with the per-token settlement value. */
  marks: { id: string; marketId: string; settlementPrice: string }[];
  /** Distinct (market, wallet) pairs holding claimable value and not yet
   *  redeemed — the auto-redeem leg's candidates. */
  redeemCandidates: { marketId: string; walletAddress: string }[];
  /** RESOLVED rows whose winner the resolutions log doesn't know yet —
   *  held for a later tick, never guessed. */
  heldUnknownWinner: number;
}

/**
 * Decide the settlement writes for one pass, pure: each unsettled position
 * on a finished market settles at $1/$0 per side ($0.50 on INVALID) per
 * `settlementPriceFor`; positions whose settled value is positive and that
 * were never redeemed become auto-redeem candidates. A market whose winner
 * is unknown holds — the asymmetry doctrine again (a wrong settlement
 * price in the mirror misreports P/L; a late one is just late).
 */
export function planPositionSettlement(
  rows: readonly SettleablePositionRow[],
  winnerByMarket: ReadonlyMap<string, number>,
): PositionSettlementPlan {
  const plan: PositionSettlementPlan = { marks: [], redeemCandidates: [], heldUnknownWinner: 0 };
  const candidateKeys = new Set<string>();
  for (const row of rows) {
    if (row.side !== "yes" && row.side !== "no") continue;
    const price = settlementPriceFor(row.side, row.state, winnerByMarket.get(row.marketId) ?? null);
    if (price === null) {
      plan.heldUnknownWinner += 1;
      continue;
    }
    plan.marks.push({ id: row.id, marketId: row.marketId, settlementPrice: price });
    if (Number(price) > 0 && row.redeemedAt === null) {
      const key = `${row.marketId}:${row.walletAddress}`;
      if (!candidateKeys.has(key)) {
        candidateKeys.add(key);
        plan.redeemCandidates.push({ marketId: row.marketId, walletAddress: row.walletAddress });
      }
    }
  }
  return plan;
}

export interface AgentRedeemSummary {
  attempted: number;
  redeemed: number;
  skippedNoBalance: number;
  skippedNotRedeemable: number;
  failures: { marketId: string; error: string }[];
}

export interface SettlementSummary {
  scanned: number;
  positionsSettled: number;
  heldUnknownWinner: number;
  /** Circle auto-redeem leg, or a string explaining why it didn't run. */
  agentRedeems: AgentRedeemSummary | string;
}

/** Injectable seam for tests: the Circle redemption executor. */
export interface SettlementDeps {
  executeRedeem?: (args: {
    walletId: string;
    to: `0x${string}`;
    callData: `0x${string}`;
  }) => Promise<{ txHash: `0x${string}` }>;
}

/**
 * The post-resolution settlement pass (P-006), extending the reclaim sweep
 * pattern: after a market resolves,
 *
 *  (a) every unsettled `market_positions` row on it is stamped
 *      `settledAt`/`settlementPrice` ($1 winning side, $0 losing, $0.50
 *      INVALID) so portfolio P/L can realize without waiting for a claim;
 *  (b) positions held by AGENT wallets (Circle DCW — server-controlled)
 *      auto-redeem through the existing redeem machinery: the market's
 *      LIVE on-chain state picks redeem vs redeemInvalid (exactly like the
 *      user route), the market address is admitted to the Circle target
 *      allowlist from OUR factory read, and the confirmed receipt stamps
 *      `redeemedAt`/`redeemTxHash` plus a `market_redeem` audit row.
 *      Redemption is an inflow, so no spending cap is involved — the same
 *      posture as the user redeem route;
 *  (c) user-custody positions cannot be force-redeemed (the user must
 *      sign) — they stay `settledAt` set + `redeemedAt` null, which is
 *      precisely what the redeemable API surfaces as claimable. No
 *      double-count: realized P/L reads settlement fields, claims read
 *      redemption fields.
 *
 * Idempotent: settled rows (settledAt NOT null) never re-enter, the redeem
 * leg is gated on live token balances (a redeemed wallet reads zero), and
 * every leg isolates per-item failures.
 */
export async function settleResolvedPositions(
  db: DB,
  chainId: SupportedChainId = ARC_CHAIN_ID,
  deps: SettlementDeps = {},
): Promise<SettlementSummary> {
  const rows = await db
    .select({
      id: marketPositions.id,
      marketId: marketPositions.marketId,
      walletAddress: marketPositions.walletAddress,
      side: marketPositions.side,
      userId: marketPositions.userId,
      size: marketPositions.size,
      redeemedAt: marketPositions.redeemedAt,
      state: marketsSchema.state,
      yesToken: marketsSchema.yesToken,
      noToken: marketsSchema.noToken,
    })
    .from(marketPositions)
    .innerJoin(marketsSchema, eq(marketPositions.marketId, marketsSchema.marketId))
    .where(
      and(
        eq(marketsSchema.chainId, chainId),
        inArray(marketsSchema.state, ["RESOLVED", "SETTLED", "INVALID"]),
        isNull(marketPositions.settledAt),
      ),
    );

  const summary: SettlementSummary = {
    scanned: rows.length,
    positionsSettled: 0,
    heldUnknownWinner: 0,
    agentRedeems: "nothing to redeem",
  };
  if (rows.length === 0) return summary;

  // Winner per market (market vocabulary: 0 = YES pays) from the
  // resolutions log; later rows win so overrides supersede.
  const marketIds = [...new Set(rows.map((r) => r.marketId))];
  const winnerByMarket = new Map<string, number>();
  const resRows = await db
    .select({
      marketId: resolutions.marketId,
      winningOutcomeIndex: resolutions.winningOutcomeIndex,
    })
    .from(resolutions)
    .where(inArray(resolutions.marketId, marketIds))
    .orderBy(asc(resolutions.createdAt));
  for (const r of resRows) {
    if (r.winningOutcomeIndex !== null) winnerByMarket.set(r.marketId, r.winningOutcomeIndex);
  }

  const plan = planPositionSettlement(rows, winnerByMarket);
  summary.heldUnknownWinner = plan.heldUnknownWinner;

  const now = new Date();
  const rowById = new Map(rows.map((r) => [r.id, r]));
  for (const mark of plan.marks) {
    const marked = await db
      .update(marketPositions)
      .set({ settledAt: now, settlementPrice: mark.settlementPrice, updatedAt: now })
      .where(and(eq(marketPositions.id, mark.id), isNull(marketPositions.settledAt)))
      .returning({ id: marketPositions.id });
    summary.positionsSettled += 1;
    // Task 062 / PF-015, PF-021 — "settle market → settlement appears":
    // one timeline entry per position the mark closed (idempotent via the
    // guarded update above — a re-run marks nothing and writes nothing).
    const row = rowById.get(mark.id);
    if (marked.length > 0 && row) {
      const price = Number(mark.settlementPrice);
      const tokens = Number(row.size) / 1e6;
      await recordActivity(db, {
        kind: "settlement",
        actor: "system",
        userId: row.userId,
        walletAddress: row.walletAddress,
        chainId,
        marketId: row.marketId,
        positionRef: row.id,
        asset: `${row.side.toUpperCase()} side`,
        amountRaw: row.size,
        valueUsd: Number.isFinite(price) ? Number((tokens * price).toFixed(2)) : null,
        data: { settlementPrice: mark.settlementPrice, side: row.side },
      });
    }
  }

  if (plan.redeemCandidates.length === 0) return summary;

  // (b) — the agent auto-redeem leg. Wallets in `agent_wallets` are Circle
  // DCW (server-controlled); anything else is user custody and stays (c).
  const wallets = [...new Set(plan.redeemCandidates.map((c) => c.walletAddress))];
  const agentRows = await db
    .select({ address: agentWallets.address, circleWalletId: agentWallets.circleWalletId })
    .from(agentWallets)
    .where(inArray(agentWallets.address, wallets));
  const agentByAddress = new Map(agentRows.map((w) => [w.address.toLowerCase(), w]));
  const agentCandidates = plan.redeemCandidates.filter((c) =>
    agentByAddress.has(c.walletAddress.toLowerCase()),
  );
  if (agentCandidates.length === 0) return summary;

  let cfg: ReturnType<typeof marketsCfg>;
  try {
    cfg = marketsCfg(chainId);
  } catch {
    summary.agentRedeems = "disabled (markets not deployed on this chain)";
    return summary;
  }
  const client = getRpcClient(chainId);
  const tokensByMarket = new Map(
    rows.map((r) => [r.marketId, { yesToken: r.yesToken, noToken: r.noToken }]),
  );
  const executeRedeem =
    deps.executeRedeem ??
    (async (args: { walletId: string; to: `0x${string}`; callData: `0x${string}` }) => {
      const result = await executeAgentCalldata(args);
      return { txHash: result.txHash };
    });

  const redeems: AgentRedeemSummary = {
    attempted: 0,
    redeemed: 0,
    skippedNoBalance: 0,
    skippedNotRedeemable: 0,
    failures: [],
  };
  summary.agentRedeems = redeems;

  for (const candidate of agentCandidates) {
    const wallet = agentByAddress.get(candidate.walletAddress.toLowerCase());
    const tokens = tokensByMarket.get(candidate.marketId);
    if (!wallet || !tokens?.yesToken || !tokens.noToken) continue;
    redeems.attempted += 1;
    try {
      const market = await client.readContract({
        address: cfg.markets.factory,
        abi: MARKET_FACTORY_ABI,
        functionName: "marketOf",
        args: [candidate.marketId as `0x${string}`],
      });
      if (market === "0x0000000000000000000000000000000000000000") continue;
      // The LIVE on-chain state picks the function — the DB row can lead
      // the chain briefly right after a resolve tx; wait for the chain.
      const state = await client.readContract({
        address: market,
        abi: MARKET_ABI,
        functionName: "state",
      });
      const fn = redeemFunctionForOnchainState(state);
      if (fn === null) {
        redeems.skippedNotRedeemable += 1;
        continue;
      }
      const [yesBal, noBal] = await Promise.all(
        [tokens.yesToken, tokens.noToken].map((t) =>
          client.readContract({
            address: t as `0x${string}`,
            abi: ERC20_BALANCE_OF_ABI,
            functionName: "balanceOf",
            args: [wallet.address as `0x${string}`],
          }),
        ),
      );
      if (yesBal === 0n && noBal === 0n) {
        // Already redeemed on-chain (or never held) — stamp the mirror so
        // the pass converges instead of retrying forever.
        redeems.skippedNoBalance += 1;
        await db
          .update(marketPositions)
          .set({ redeemedAt: now, updatedAt: now })
          .where(
            and(
              eq(marketPositions.marketId, candidate.marketId),
              eq(marketPositions.walletAddress, candidate.walletAddress),
              isNull(marketPositions.redeemedAt),
            ),
          );
        continue;
      }
      // Server-trusted read → allowlist admission (the agent-trade pattern).
      registerDynamicTargets([market]);
      const { txHash } = await executeRedeem({
        walletId: wallet.circleWalletId,
        to: market,
        callData: redeemCalldata(fn),
      });
      await db
        .update(marketPositions)
        .set({ redeemedAt: now, redeemTxHash: txHash.toLowerCase(), updatedAt: now })
        .where(
          and(
            eq(marketPositions.marketId, candidate.marketId),
            eq(marketPositions.walletAddress, candidate.walletAddress),
            isNull(marketPositions.redeemedAt),
          ),
        );
      await logAudit({
        walletAddress: candidate.walletAddress,
        action: "market_redeem",
        outcome: "success",
        txHash: txHash.toLowerCase(),
        chainId,
        params: { marketId: candidate.marketId, automated: true, trigger: "settlement-sweep" },
      });
      redeems.redeemed += 1;
    } catch (err) {
      redeems.failures.push({
        marketId: candidate.marketId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (redeems.redeemed > 0) {
    logger.info({ chainId, ...redeems }, "markets: auto-redeemed agent positions");
  }
  return summary;
}

export async function filterPlanToExistingMarkets(
  plan: ResolutionPlan,
  chainId: SupportedChainId = ARC_CHAIN_ID,
): Promise<ResolutionPlan> {
  const ids = [...new Set([...plan.freezes, ...plan.submissions.map((s) => s.marketId)])];
  if (ids.length === 0) return plan;
  const cfg = marketsCfg(chainId);
  const client = getRpcClient(chainId);

  const exists = new Map<string, boolean>();
  await Promise.all(
    ids.map(async (id) => {
      const addr = await client.readContract({
        address: cfg.markets.factory,
        abi: MARKET_FACTORY_ABI,
        functionName: "marketOf",
        args: [id],
      });
      exists.set(id, addr !== "0x0000000000000000000000000000000000000000");
    }),
  );

  return {
    freezes: plan.freezes.filter((id) => exists.get(id)),
    submissions: plan.submissions.filter((s) => exists.get(s.marketId)),
    held: plan.held,
    assessments: plan.assessments,
  };
}

/**
 * Review N1 — whether a redeem failed only because the seeder holds nothing
 * redeemable (the losing side). Walks the error chain for the decoded
 * `NothingToRedeem` revert (MARKET_ABI declares it), then the message.
 */
export function isNothingToRedeem(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 8 && e instanceof Error; i++) {
    const named = (e as { data?: { errorName?: unknown } }).data?.errorName;
    if (named === "NothingToRedeem") return true;
    if (/NothingToRedeem/.test(e.message)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
