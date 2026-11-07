/**
 * Task 109 (D-145) — pricing a paper trade.
 *
 * Pure over injected readers so the decision tree is unit-tested: the
 * game and its side's price come from the canonical tables; when a Mantua
 * market exists the fill is the REAL quoter's output for this exact input
 * (`quoteMarketTrade`, the same builder as the user's ticket and the
 * agent's simulation) with the pool's recorded depth; when none exists
 * the sportsbook-derived reference line prices it with the hook's ceiling
 * fee and no price impact. Which one happened is on the quote, and later
 * on the fill, as `fillSource`.
 */

import type { MarketTradeQuote } from "../sports/market-trade-build.ts";
import {
  MarketClosedError,
  MarketDataOutageError,
  MarketsNotDeployedError,
  NoMarketError,
} from "../sports/market-trade-build.ts";
import type { PaperFillSource } from "../../db/schema/paper.ts";
import {
  paperTradability,
  poolFill,
  referenceFill,
  validatePaperAmount,
  type PaperDirection,
  type PaperFillMath,
  type PaperTradability,
} from "./paper-core.ts";

export interface PaperEventRead {
  providerEventId: string;
  league: string | null;
  status: string;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  /** The provider's home-win line, bps (null when unpriced). */
  homeWinProbabilityBps: number | null;
  /** The Mantua market for each side, when minted. */
  marketIds: { 0: string | null; 1: string | null };
}

export interface PoolState {
  /** YES implied probability, bps. */
  priceBps: number;
  /** Value depth 2·L·√p, USDC; null when never recorded. */
  depthUsdc: number | null;
}

export interface PaperQuoteDeps {
  event: (providerEventId: string) => Promise<PaperEventRead | null>;
  /** Latest recorded pool price and depth for a market, null when none. */
  pool: (marketId: string) => Promise<PoolState | null>;
  /** The real quoter; throws the builder's typed errors. */
  poolQuote: (args: {
    providerEventId: string;
    outcomeIndex: 0 | 1;
    direction: PaperDirection;
    amountRaw: bigint;
  }) => Promise<MarketTradeQuote>;
  now: () => number;
}

export interface PaperQuoteArgs {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  direction: PaperDirection;
  /** Human units: USDC for buys, contracts for sells. */
  amount: number;
}

export interface PaperQuote {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  outcomeLabel: string;
  matchup: string;
  league: string | null;
  eventStartsAt: string;
  eventStatus: string;
  marketId: string | null;
  direction: PaperDirection;
  amount: number;
  tradable: PaperTradability;
  /** The side's price before the trade, bps (pool mark or reference line). */
  referencePriceBps: number | null;
  referenceSource: PaperFillSource | null;
  fill: PaperFillMath | null;
  fillSource: PaperFillSource | null;
  priceImpactBps: number | null;
  depthUsdc: number | null;
  /** Buys: what the contracts pay if the side wins. */
  payoutIfWinUsdc: number | null;
  /** Why the pool quote was not used, when a market existed. */
  note: string | null;
  quotedAt: string;
}

export function outcomeLabelFor(event: PaperEventRead, outcomeIndex: 0 | 1): string {
  return `${outcomeIndex === 0 ? event.homeTeam : event.awayTeam} to win`;
}

function sideBps(homeBps: number | null, outcomeIndex: 0 | 1): number | null {
  if (homeBps === null) return null;
  return outcomeIndex === 0 ? homeBps : 10_000 - homeBps;
}

export async function quotePaperTrade(
  deps: PaperQuoteDeps,
  args: PaperQuoteArgs,
): Promise<PaperQuote> {
  const nowMs = deps.now();
  const quotedAt = new Date(nowMs).toISOString();
  const event = await deps.event(args.providerEventId);
  const base = {
    providerEventId: args.providerEventId,
    outcomeIndex: args.outcomeIndex,
    direction: args.direction,
    amount: args.amount,
    quotedAt,
  };
  if (!event) {
    return {
      ...base,
      outcomeLabel: `Game ${args.providerEventId}`,
      matchup: "",
      league: null,
      eventStartsAt: quotedAt,
      eventStatus: "unknown",
      marketId: null,
      tradable: paperTradability(null, nowMs),
      referencePriceBps: null,
      referenceSource: null,
      fill: null,
      fillSource: null,
      priceImpactBps: null,
      depthUsdc: null,
      payoutIfWinUsdc: null,
      note: null,
    };
  }
  const marketId = event.marketIds[args.outcomeIndex];
  const pool = marketId ? await deps.pool(marketId) : null;
  const bookBps = sideBps(event.homeWinProbabilityBps, args.outcomeIndex);
  const referencePriceBps = pool?.priceBps ?? bookBps;
  const referenceSource: PaperFillSource | null =
    pool !== null ? "pool" : bookBps !== null ? "reference" : null;
  const common = {
    ...base,
    outcomeLabel: outcomeLabelFor(event, args.outcomeIndex),
    matchup: `${event.awayTeam} at ${event.homeTeam}`,
    league: event.league,
    eventStartsAt: event.startsAt.toISOString(),
    eventStatus: event.status,
    marketId,
    referencePriceBps,
    referenceSource,
  };
  const untradable = (tradable: PaperTradability, note: string | null = null): PaperQuote => ({
    ...common,
    tradable,
    fill: null,
    fillSource: null,
    priceImpactBps: null,
    depthUsdc: pool?.depthUsdc ?? null,
    payoutIfWinUsdc: null,
    note,
  });

  const amountError = validatePaperAmount(args.direction, args.amount);
  if (amountError) return untradable({ ok: false, code: "unpriced", reason: amountError });
  const tradable = paperTradability(
    { status: event.status, startsAtMs: event.startsAt.getTime(), priceBps: referencePriceBps },
    nowMs,
  );
  if (!tradable.ok) return untradable(tradable);
  // paperTradability guarantees a price past this point.
  const refBps = referencePriceBps as number;

  let fill: PaperFillMath | null = null;
  let fillSource: PaperFillSource = "reference";
  let note: string | null = null;
  if (marketId) {
    try {
      const q = await deps.poolQuote({
        providerEventId: args.providerEventId,
        outcomeIndex: args.outcomeIndex,
        direction: args.direction,
        amountRaw: BigInt(Math.round(args.amount * 1e6)),
      });
      fill = poolFill(args.direction, q.quote.amountIn, q.quote.amountOut, q.fee.feeUsdcRaw);
      fillSource = "pool";
    } catch (err) {
      if (err instanceof MarketClosedError) {
        return untradable({ ok: false, code: "closed", reason: err.message });
      }
      if (err instanceof MarketDataOutageError && args.direction === "buy") {
        return untradable({ ok: false, code: "closed", reason: err.message });
      }
      if (err instanceof NoMarketError || err instanceof MarketsNotDeployedError) {
        note = "No tradable pool for this market yet; priced from the reference line.";
      } else {
        note = `Pool quote unavailable (${err instanceof Error ? err.message : String(err)}); priced from the reference line.`;
      }
    }
  }
  if (!fill) fill = referenceFill(args.direction, args.amount, refBps);
  const priceImpactBps =
    fillSource === "pool"
      ? args.direction === "buy"
        ? fill.fillPriceBps - refBps
        : refBps - fill.fillPriceBps
      : null;
  return {
    ...common,
    tradable,
    fill,
    fillSource,
    priceImpactBps,
    depthUsdc: pool?.depthUsdc ?? null,
    payoutIfWinUsdc: args.direction === "buy" ? Math.round(fill.contracts * 100) / 100 : null,
    note,
  };
}
