/**
 * One builder for every outcome-token trade — the user route, the strategy
 * executor, and the agent all call THIS, so there is exactly one place that
 * knows how to quote and encode a market swap. Divergence between "what the
 * user's button does" and "what the automation does" is the bug class this
 * file exists to prevent.
 */

import { parseAbi } from "viem";
import { and, eq } from "drizzle-orm";

const MARKET_STARTS_AT_ABI = parseAbi(["function startsAt() view returns (uint64)"]);
import { db as defaultDb, type DB } from "../../db/client.ts";
import { events, markets as marketsTable } from "../../db/schema/index.ts";
import { ARC_CHAIN_ID, type SupportedChainId } from "../chains.ts";
import { getRpcClient } from "../rpc-client.ts";
import { computeMarketId } from "../market-id.ts";
import {
  MAX_SQRT_PRICE_LIMIT,
  MIN_SQRT_PRICE_LIMIT,
  buildPoolSwapTestCalldata,
} from "../v4-onchain-swap.ts";
import { readSlot0 } from "../v4-state-view.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import {
  MARKETS_BY_CHAIN,
  MARKETS_PERIPHERY_BY_CHAIN,
  MARKET_ABI,
  MARKET_FACTORY_ABI,
} from "../markets-contracts.ts";
import { planMarketPool } from "./market-pool.ts";
import { quoteMarketFee, type MarketFeeQuote } from "./market-fee.ts";
import { withMarketHookErrors } from "./market-hook-errors.ts";
import { MAX_EVENT_DURATION_SECONDS } from "./strategies.ts";
import { getToken } from "../tokens.ts";
import { DEFAULT_SLIPPAGE_BPS } from "../constants.ts";
import { assertSlippageBounds } from "../slippage.ts";
import { sqrtBigInt } from "../sqrt-price.ts";
import { assertSwapRoute } from "../swap-route.ts";

/**
 * C-004 — the platform currency is the chain's canonical USDC (on Arc
 * Mainnet: 0x3600000000000000000000000000000000000000). Every market's
 * collateral, quote, fee accrual, and redemption is denominated in it, so a
 * markets deployment wired to any other token is a config error that would
 * silently misdenominate balances, spending-cap accounting (which treats
 * the exact USDC input as the USD value), and settlement. Fail loudly at
 * the trade/seed choke points instead.
 */
export function assertUsdcCollateral(chainId: SupportedChainId, collateral: `0x${string}`): void {
  const usdc = getToken("USDC", chainId).address;
  if (collateral.toLowerCase() !== usdc.toLowerCase()) {
    throw new Error(
      `Markets deployment on chain ${String(chainId)} declares collateral ${collateral}, ` +
        `not the canonical USDC ${usdc} — refusing to build the trade`,
    );
  }
}

const V4_QUOTER_ABI = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);

export class NoMarketError extends Error {
  constructor(providerEventId: string) {
    super(`No market for game ${providerEventId}`);
    this.name = "NoMarketError";
  }
}

/**
 * The sports-market stack (factory / periphery / Dynamic Market hook) has
 * no deployment on the target chain — the gated state, not a bug. Routes
 * map this to a clean "markets aren't live here yet" response instead of
 * an opaque 502 (B7 edge case: MARKETS_BY_CHAIN empty ⇒ gated errors,
 * never opaque throws).
 */
export class MarketsNotDeployedError extends Error {
  constructor(chainId: SupportedChainId) {
    super(
      `Sports markets are not deployed on chain ${String(chainId)} yet — ` +
        `outcome-token trading opens when the market contracts land.`,
    );
    this.name = "MarketsNotDeployedError";
  }
}

/** Betting window is over: the event is FINAL (or void), the market is
 *  frozen/resolved, or the D-103 time backstop has elapsed. In-play
 *  (D-103) trading runs before AND during the game — kickoff alone closes
 *  nothing. The hook enforces the same state-driven freeze on-chain; this
 *  check turns that guaranteed revert into a clean, quotable-in-advance
 *  error. */
export class MarketClosedError extends Error {
  constructor(providerEventId: string, detail?: string) {
    super(
      `Betting is closed for game ${providerEventId}${detail ? ` — ${detail}` : ""}. ` +
        `Positions can still be redeemed after the market resolves.`,
    );
    this.name = "MarketClosedError";
  }
}

/**
 * P-012 — in-play quoting halt on a data-feed outage. During the game the
 * server refuses to BUILD new buys while its own view of the event is dark:
 * a quote priced off a game state that stopped updating is exactly the
 * toxic-flow window the D-103 degradation ladder exists for. On-chain stays
 * open-but-clamped (the hook's fee/cap ladder); exits (sells) still build,
 * so existing positions are never trapped by the halt.
 */
/**
 * D-189 — a buy into a market whose seed liquidity is not confirmed. Not a
 * MarketClosedError: paper trading falls back to outside prices for it.
 */
export class MarketUnfundedError extends Error {
  readonly providerEventId: string;
  constructor(providerEventId: string, reason: string) {
    super(`Market for ${providerEventId} is not open for buying yet: ${reason}.`);
    this.name = "MarketUnfundedError";
    this.providerEventId = providerEventId;
  }
}

export class MarketDataOutageError extends Error {
  constructor(providerEventId: string, detail: string) {
    super(
      `Trading is paused for game ${providerEventId} — the live data feed is ` +
        `stale (${detail}). New positions resume when the feed recovers; ` +
        `selling an existing position is unaffected.`,
    );
    this.name = "MarketDataOutageError";
  }
}

/**
 * How stale the ingest pipeline's view of an in-play event may be before
 * new buys halt. The game-time ingest tick (`/api/cron/live-sync`, Phase 7)
 * fires every five minutes from the GitHub scheduler, whose firing drifts by
 * a few minutes; fifteen minutes of silence during a LIVE game means at
 * least two consecutive ticks were missed — an outage, not jitter. (Before
 * Phase 7 this was ten minutes against a sync that only ran daily, so the
 * halt was effectively permanent.) Deliberately looser than the resolution
 * path's MAX_RESOLUTION_FEED_AGE_MS (settling needs fresher data than
 * quoting) and tighter than STORE_POLL_MAX_AGE_MS (a pre-game lull is
 * harmless; a live-game lull is not). `/api/status` applies the same
 * number so the banner and the refusal agree.
 */
export const IN_PLAY_FEED_MAX_AGE_MS = 15 * 60_000;

/** What the tradability gate needs to know — the canonical DB's view. */
export interface TradeGateRow {
  /** events.status: scheduled | in_progress | final | postponed | cancelled */
  status: string;
  /** Kickoff, ms epoch. */
  startsAtMs: number;
  /** events.last_polled_at, ms epoch — null when never polled. */
  lastPolledAtMs: number | null;
  /** markets.state for this exact market, when a row exists. */
  marketState: string | null;
  /** D-189 — markets.funded_at is set: the pool's seed is confirmed at its
   *  target. False for no row, an unfunded or a partly funded market. */
  funded: boolean;
}

export type Tradability =
  | { kind: "open" }
  | { kind: "closed"; reason: string }
  | { kind: "halted"; reason: string }
  | { kind: "unfunded"; reason: string };

/**
 * D-103 tradability, pure and tested:
 *
 *  - CLOSED on a final/void event, a FROZEN/RESOLVED/SETTLED/INVALID
 *    market row, or past `startsAt + MAX_EVENT_DURATION_SECONDS` (the
 *    permissionless backstop — no market outlives its event);
 *  - HALTED (P-012, buys only) while the event is in play and the ingest
 *    pipeline's `lastPolledAt` is older than IN_PLAY_FEED_MAX_AGE_MS —
 *    absence of a poll timestamp counts as an outage, never as fresh;
 *  - OPEN otherwise — including in play with a live feed, and for every
 *    sell (exits ride through outages untouched).
 */
export function assessMarketTradability(
  gate: TradeGateRow,
  direction: "buy" | "sell",
  nowMs: number,
): Tradability {
  if (gate.status === "final" || gate.status === "postponed" || gate.status === "cancelled") {
    return { kind: "closed", reason: `the game is ${gate.status}` };
  }
  if (
    gate.marketState !== null &&
    ["FROZEN", "RESOLVED", "SETTLED", "INVALID"].includes(gate.marketState)
  ) {
    return { kind: "closed", reason: `the market is ${gate.marketState.toLowerCase()}` };
  }
  if (nowMs >= gate.startsAtMs + MAX_EVENT_DURATION_SECONDS * 1000) {
    return { kind: "closed", reason: "the event's maximum duration has elapsed" };
  }
  // D-189 — no buy into a pool whose seed is not confirmed at target. A
  // sell (an exit) is never blocked by funding.
  if (direction === "buy" && !gate.funded) {
    return { kind: "unfunded", reason: "the market's liquidity is not funded yet" };
  }
  const inPlay = gate.status === "in_progress" || nowMs >= gate.startsAtMs;
  if (inPlay && direction === "buy") {
    const age = gate.lastPolledAtMs === null ? null : nowMs - gate.lastPolledAtMs;
    if (age === null || age > IN_PLAY_FEED_MAX_AGE_MS) {
      return {
        kind: "halted",
        reason: age === null ? "no ingest record for a live game" : `feed ${String(age)}ms behind`,
      };
    }
  }
  return { kind: "open" };
}

/** The default gate loader — the canonical events row (+ this market's
 *  state) by provider event id. Null when the event was never ingested. */
async function loadTradeGate(
  db: DB,
  providerEventId: string,
  marketId: string,
): Promise<TradeGateRow | null> {
  const rows = await db
    .select({
      status: events.status,
      startsAt: events.startsAt,
      lastPolledAt: events.lastPolledAt,
      marketState: marketsTable.state,
      fundedAt: marketsTable.fundedAt,
    })
    .from(events)
    .leftJoin(
      marketsTable,
      and(eq(marketsTable.eventId, events.id), eq(marketsTable.marketId, marketId)),
    )
    .where(eq(events.providerEventId, providerEventId))
    .limit(1);
  const row = rows.at(0);
  if (!row) return null;
  return {
    status: row.status,
    startsAtMs: row.startsAt.getTime(),
    lastPolledAtMs: row.lastPolledAt?.getTime() ?? null,
    marketState: row.marketState ?? null,
    funded: row.fundedAt != null,
  };
}

/**
 * C-019 — the USD magnitude a market trade consumes from the daily spending
 * cap: buys spend USDC, and USDC is the cap's unit of account, so the exact
 * input amount IS the USD value (no price feed involved — the same convention
 * the chat tool's `trade_market` uses). Sells are exits — they return USDC —
 * so they consume nothing and the route must not check or record them.
 * Returns null for a sell (no cap touch), the USD value for a buy.
 */
export function marketTradeSpendUsd(direction: "buy" | "sell", amountRaw: bigint): number | null {
  return direction === "buy" ? Number(amountRaw) / 1e6 : null;
}

/** Quote-derived minimum acceptable output: `amountOut × (1 − slippage)`.
 *  Surfaced to the client alongside the quote; the on-chain enforcement of
 *  the same tolerance travels as the sqrtPriceLimitX96 in the calldata. */
export function marketMinOut(amountOut: bigint, slippageBps: number): bigint {
  assertSlippageBounds(slippageBps);
  return (amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
}

/**
 * B7-003 — the in-calldata slippage bound for a market swap.
 *
 * The market periphery's swap router is v4-core's stock PoolSwapTest,
 * which carries no `amountOutMinimum` field — the one protection lever
 * that rides in the signed transaction is `SwapParams.sqrtPriceLimitX96`:
 * the PoolManager will not execute past that price, and with exact-input
 * semantics any input it can't fill within the bound stays with the
 * sender. So the min-out contract becomes: *execution price is bounded;
 * if the pool moved beyond tolerance you get a bounded partial fill (or
 * nothing) and keep the rest of your input* — protection in the calldata,
 * not display-only (031 principle).
 *
 * The bound is anchored on the trade's own projected landing price, not
 * the spot price, so a healthy fill's own price impact doesn't trip it:
 *
 *   p_spot = (sqrtPriceX96 / 2^96)²         (token1 per token0)
 *   p_eff  = quoted average execution price (out/in, direction-adjusted)
 *   p_land ≈ 2·p_eff − p_spot               (final marginal price for
 *                                            ~uniform liquidity: the
 *                                            average sits midway between
 *                                            start and end price)
 *   limit  = p_land shifted by ±slippageBps, converted back to sqrt form.
 *
 * All integer math (Q192 fixed point + integer sqrt); clamped inside v4's
 * legal sqrt bounds and kept strictly on the correct side of spot so the
 * PoolManager never rejects the direction.
 */
export function marketSwapSqrtPriceLimit(args: {
  spotSqrtPriceX96: bigint;
  zeroForOne: boolean;
  amountIn: bigint;
  amountOut: bigint;
  slippageBps: number;
}): bigint {
  const { spotSqrtPriceX96, zeroForOne, amountIn, amountOut, slippageBps } = args;
  assertSlippageBounds(slippageBps);
  if (spotSqrtPriceX96 <= 0n) throw new Error("spotSqrtPriceX96 must be positive");
  if (amountIn <= 0n || amountOut <= 0n) throw new Error("quote amounts must be positive");

  const pSpot = spotSqrtPriceX96 * spotSqrtPriceX96; // price in X192
  // Effective price is token1-per-token0 whichever way the swap runs.
  const pEff = zeroForOne ? (amountOut << 192n) / amountIn : (amountIn << 192n) / amountOut;
  // Projected post-fill marginal price; a degenerate (>50% impact) quote
  // projects ≤ 0 — fall back to the direction's extreme (the trade is
  // already consuming most of the pool; the slippage band is meaningless).
  const pLand = 2n * pEff - pSpot;
  if (pLand <= 0n) return zeroForOne ? MIN_SQRT_PRICE_LIMIT : MAX_SQRT_PRICE_LIMIT;

  const pLimit = zeroForOne
    ? (pLand * BigInt(10_000 - slippageBps)) / 10_000n
    : (pLand * BigInt(10_000 + slippageBps)) / 10_000n;
  let limit = sqrtBigInt(pLimit);

  // Keep the limit strictly on the correct side of spot (v4 rejects a
  // zeroForOne swap whose limit is ≥ current price, and vice versa), and
  // inside the legal sqrt-price range.
  if (zeroForOne) {
    if (limit >= spotSqrtPriceX96) limit = spotSqrtPriceX96 - 1n;
    if (limit < MIN_SQRT_PRICE_LIMIT) limit = MIN_SQRT_PRICE_LIMIT;
  } else {
    if (limit <= spotSqrtPriceX96) limit = spotSqrtPriceX96 + 1n;
    if (limit > MAX_SQRT_PRICE_LIMIT) limit = MAX_SQRT_PRICE_LIMIT;
  }
  return limit;
}

export interface BuiltMarketTrade {
  to: `0x${string}`;
  data: `0x${string}`;
  value: string;
  approvalTarget: `0x${string}` | null;
  inputToken: `0x${string}`;
  marketId: `0x${string}`;
  marketAddress: `0x${string}`;
  yesToken: `0x${string}`;
  /** The price bound encoded in `data` — on-chain slippage protection. */
  sqrtPriceLimitX96: string;
  /** SEC-016 — unix-seconds deadline encoded in `data` as hookData. */
  deadline: string;
  quote: {
    amountIn: string;
    amountOut: string;
    /** Quote − slippage tolerance; the calldata's price bound enforces
     *  the same tolerance on-chain. */
    amountOutMinimum: string;
    effectivePriceBps: number | null;
  };
  /**
   * D-105 fee (H-012): what the hook's `beforeSwap` will charge for this
   * exact input in the current pool state, from `quoteFee` — the same code
   * path — so the UI's Position / Estimated fee / Total is the execution.
   */
  fee: MarketFeeQuote;
}

/**
 * Task 050 — the pre-trade QUOTE: what the trade ticket renders while the
 * user is still choosing an amount. Everything `BuiltMarketTrade` carries
 * EXCEPT what makes it executable — no `to`/`data`/`value`, no approval
 * target, no encoded price bound. Nothing in this shape can be signed into
 * a transaction, which is exactly why the quote route may hand it out after
 * a read-only cap check and without inking the daily ledger (C-019 ink is
 * reserved for calldata issuance).
 */
export type MarketTradeQuote = Pick<
  BuiltMarketTrade,
  "marketId" | "marketAddress" | "yesToken" | "quote" | "fee"
>;

/** Strip a built trade down to its non-executable quote. Pure. */
export function toMarketTradeQuote(built: BuiltMarketTrade): MarketTradeQuote {
  const { marketId, marketAddress, yesToken, quote, fee } = built;
  return { marketId, marketAddress, yesToken, quote, fee };
}

/**
 * Quote one trade without issuing calldata — the same builder, the same
 * on-chain quoter and hook fee, so the number on the ticket is the number
 * the later `buildMarketTrade` call executes against (modulo pool movement
 * in between, which the calldata's own quote and price bound cover).
 */
export async function quoteMarketTrade(
  args: Parameters<typeof buildMarketTrade>[0],
  deps: { db?: DB } = {},
): Promise<MarketTradeQuote> {
  return toMarketTradeQuote(await buildMarketTrade(args, deps));
}

/**
 * Quote + encode one trade. `direction` "buy" spends USDC for YES;
 * "sell" spends YES for USDC. `amountRaw` is the exact input (6dp).
 * `slippageBps` (default `DEFAULT_SLIPPAGE_BPS`, hard-capped at
 * `MAX_SLIPPAGE_BPS` via `assertSlippageBounds`) becomes the on-chain
 * `sqrtPriceLimitX96` bound in the returned calldata — both directions,
 * same protection.
 */
export async function buildMarketTrade(
  args: {
    providerEventId: string;
    /** 0 home, 1 away, 2 the Draw market where the game has one (D-183). */
    outcomeIndex: 0 | 1 | 2;
    direction: "buy" | "sell";
    amountRaw: bigint;
    chainId?: SupportedChainId;
    slippageBps?: number;
  },
  deps: { db?: DB } = {},
): Promise<BuiltMarketTrade> {
  const chainId = args.chainId ?? ARC_CHAIN_ID;
  const slippageBps = args.slippageBps ?? DEFAULT_SLIPPAGE_BPS;
  assertSlippageBounds(slippageBps);
  const markets = MARKETS_BY_CHAIN[chainId];
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !periphery || !dm) {
    throw new MarketsNotDeployedError(chainId);
  }
  assertUsdcCollateral(chainId, markets.collateral);
  const client = getRpcClient(chainId);
  const marketId = computeMarketId({
    providerEventId: args.providerEventId,
    marketType: "moneyline",
    outcomeIndex: args.outcomeIndex,
    chainId,
  });
  const marketAddress = await client.readContract({
    address: markets.factory,
    abi: MARKET_FACTORY_ABI,
    functionName: "marketOf",
    args: [marketId],
  });
  if (marketAddress === "0x0000000000000000000000000000000000000000") {
    throw new NoMarketError(args.providerEventId);
  }
  const yesToken = await client.readContract({
    address: marketAddress,
    abi: MARKET_ABI,
    functionName: "yesToken",
  });

  // D-103 — the betting window is state-driven, not kickoff-driven: closed
  // on final/frozen or past the time backstop, halted (buys only) on an
  // in-play feed outage (P-012). The canonical DB is the gate's source; an
  // event our own ingestion has never seen falls back to the on-chain
  // kickoff timestamp, where only the backstop can be judged.
  const nowMs = Date.now();
  const gate = await loadTradeGate(deps.db ?? defaultDb, args.providerEventId, marketId);
  if (gate) {
    const verdict = assessMarketTradability(gate, args.direction, nowMs);
    if (verdict.kind === "closed") {
      throw new MarketClosedError(args.providerEventId, verdict.reason);
    }
    if (verdict.kind === "halted") {
      throw new MarketDataOutageError(args.providerEventId, verdict.reason);
    }
    if (verdict.kind === "unfunded") {
      throw new MarketUnfundedError(args.providerEventId, verdict.reason);
    }
  } else {
    // An event our ingestion never saw has no funding record: fail closed.
    if (args.direction === "buy") {
      throw new MarketUnfundedError(args.providerEventId, "no funding record for this market");
    }
    const startsAt = await client.readContract({
      address: marketAddress,
      abi: MARKET_STARTS_AT_ABI,
      functionName: "startsAt",
    });
    if (Number(startsAt) + MAX_EVENT_DURATION_SECONDS <= Math.floor(nowMs / 1000)) {
      throw new MarketClosedError(args.providerEventId, "the event's maximum duration has elapsed");
    }
  }
  return buildMarketSwap({
    chainId,
    slippageBps,
    marketId,
    marketAddress,
    yesToken,
    direction: args.direction,
    amountRaw: args.amountRaw,
    subject: `game ${args.providerEventId}`,
  });
}

/**
 * SEC-016 — how long a built market swap stays executable. Long enough for
 * the approval plus the swap to be signed and included; short enough that a
 * signed transaction someone holds back cannot fill much later inside its
 * price band. Enforced on-chain by the hook once it is redeployed with the
 * deadline check (the live hook ignores hookData).
 */
export const MARKET_SWAP_DEADLINE_SECONDS = 10 * 60;

/** What `buildMarketSwap` needs once the market is resolved and its gate passed. */
export interface MarketSwapArgs {
  chainId: SupportedChainId;
  slippageBps: number;
  marketId: `0x${string}`;
  marketAddress: `0x${string}`;
  yesToken: `0x${string}`;
  direction: "buy" | "sell";
  amountRaw: bigint;
  /** For error text: "game 4016…" or "combo 0xab…". */
  subject: string;
  /** Unix-seconds clock for the deadline; injected by tests. */
  nowSeconds?: number;
}

/**
 * Task 072 — the swap half of `buildMarketTrade`, shared with the combo
 * builder: pool plan, route guard, quoter, slippage bound, hook fee,
 * calldata. Every YES/USDC swap on the platform encodes through here.
 */
export async function buildMarketSwap(a: MarketSwapArgs): Promise<BuiltMarketTrade> {
  const { chainId, slippageBps, marketId, marketAddress, yesToken } = a;
  const markets = MARKETS_BY_CHAIN[chainId];
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[chainId];
  const dm = DYNAMIC_MARKET_BY_CHAIN[chainId];
  if (!markets || !periphery || !dm) throw new MarketsNotDeployedError(chainId);
  const client = getRpcClient(chainId);
  const args = { direction: a.direction, amountRaw: a.amountRaw };
  const plan = planMarketPool(yesToken, markets.collateral, dm.hook, 0.5);

  const inputIsYes = args.direction === "sell";
  const zeroForOne = inputIsYes ? plan.yesIsToken0 : !plan.yesIsToken0;
  const inputToken = inputIsYes ? yesToken : markets.collateral;
  const outputToken = inputIsYes ? markets.collateral : yesToken;

  // B7-005 / DM-112 — this pair (YES token on one side) must classify
  // "market-pool"; a cross-over would mean the routing split broke.
  assertSwapRoute("market-pool", inputToken, outputToken, chainId);

  // T-024 — the quoter runs the hook's beforeSwap; a halt or cap revert
  // surfaces as a typed MarketHookRevertError, not a generic quote failure.
  const { result } = await withMarketHookErrors(() =>
    client.simulateContract({
      address: periphery.quoter,
      abi: V4_QUOTER_ABI,
      functionName: "quoteExactInputSingle",
      args: [{ poolKey: plan.key, zeroForOne, exactAmount: args.amountRaw, hookData: "0x" }],
    }),
  );
  const [amountOut] = result;

  // B7-003 — slippage protection IN the calldata for both directions:
  // derive the sqrt-price bound from the live pool price + this quote,
  // encode it in the swap. A quote without a readable pool price would
  // mean an unbounded swap — fail closed instead.
  const slot0 = await readSlot0(plan.key, chainId);
  if (!slot0) {
    throw new Error(`Market pool for ${a.subject} has no readable price — cannot bound slippage`);
  }
  const sqrtPriceLimitX96 = marketSwapSqrtPriceLimit({
    spotSqrtPriceX96: slot0.sqrtPriceX96,
    zeroForOne,
    amountIn: args.amountRaw,
    amountOut,
    slippageBps,
  });

  // D-105 — the fee quote comes from the hook itself (H-012). A revert here
  // is a trade the hook would refuse (halt, size cap), surfaced before any
  // calldata is built.
  const fee = await withMarketHookErrors(() =>
    quoteMarketFee(client, dm.hook, plan.key, zeroForOne, args.amountRaw, inputIsYes),
  );

  const nowSeconds = a.nowSeconds ?? Math.floor(Date.now() / 1000);
  const deadline = BigInt(nowSeconds + MARKET_SWAP_DEADLINE_SECONDS);
  const calldata = buildPoolSwapTestCalldata({
    poolKey: plan.key,
    zeroForOne,
    amountInRaw: args.amountRaw,
    chainId,
    sqrtPriceLimitX96,
    deadline,
  });

  const usdc = args.direction === "buy" ? args.amountRaw : amountOut;
  const yes = args.direction === "buy" ? amountOut : args.amountRaw;
  const effectivePriceBps = yes > 0n ? Number((usdc * 10_000n) / yes) : null;

  return {
    ...calldata,
    inputToken,
    marketId,
    marketAddress,
    yesToken,
    sqrtPriceLimitX96: sqrtPriceLimitX96.toString(),
    deadline: deadline.toString(),
    quote: {
      amountIn: args.amountRaw.toString(),
      amountOut: amountOut.toString(),
      amountOutMinimum: marketMinOut(amountOut, slippageBps).toString(),
      effectivePriceBps,
    },
    fee,
  };
}
