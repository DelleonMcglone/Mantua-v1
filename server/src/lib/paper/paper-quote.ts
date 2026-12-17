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
 *
 * D-182 (owner's spec 2026-12-13) puts a tier between the two: with no
 * usable Mantua pool, a matched Polymarket or Kalshi moneyline prices the
 * fill at its best ask or bid with that venue's recorded fee
 * (`paper-external.ts`); the sportsbook line is the last resort and is
 * indicative, not executable. A position opened on a venue stays on that
 * venue (`pinned`): it is never re-priced from another source.
 */

import type { MarketTradeQuote } from "../sports/market-trade-build.ts";
import {
  MarketClosedError,
  MarketDataOutageError,
  MarketUnfundedError,
  MarketsNotDeployedError,
  NoMarketError,
} from "../sports/market-trade-build.ts";
import type {
  PaperFillSource,
  PaperMarketSource,
  PaperPricingMethod,
} from "../../db/schema/paper.ts";
import {
  comparableRow,
  isVenueSource,
  selectVenue,
  venueCandidates,
  type ComparableMarket,
  type MatchConfidence,
  type OkCandidate,
  type PaperVenueRead,
  type VenueCandidate,
} from "./paper-external.ts";
import {
  paperTradability,
  poolFill,
  referenceFill,
  validatePaperAmount,
  type PaperDirection,
  type PaperFillMath,
  type PaperTradability,
} from "./paper-core.ts";

/** 0 home, 1 away, 2 the Draw of a game that has one. */
export type PaperOutcome = 0 | 1 | 2;

export interface PaperEventRead {
  providerEventId: string;
  league: string | null;
  status: string;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  /** The provider's home-win line, bps (null when unpriced). */
  homeWinProbabilityBps: number | null;
  /** The Mantua market for each side, when minted. Side 2 is the Draw of
   *  a soccer game (D-183). */
  marketIds: { 0: string | null; 1: string | null; 2?: string | null };
  /** True for a game with three outcomes (soccer): its Draw can be traded
   *  and its away price is not the home price's complement. */
  threeWay?: boolean;
  /** A schedule league's sportsbook line per side, bps, vig removed. When
   *  present it is the reference line instead of `homeWinProbabilityBps`;
   *  a side that is null has no line. */
  lineBps?: { 0: number | null; 1: number | null; 2: number | null } | null;
  /** "nfl:BUF" style keys: Kalshi is matched on the abbreviation. */
  homeTeamKey?: string | null;
  awayTeamKey?: string | null;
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
    outcomeIndex: PaperOutcome;
    direction: PaperDirection;
    amountRaw: bigint;
  }) => Promise<MarketTradeQuote>;
  /** Polymarket's and Kalshi's markets for the game; null when the league
   *  is not covered. Absent: outside markets are never consulted. */
  venues?: (event: PaperEventRead) => Promise<PaperVenueRead | null>;
  now: () => number;
}

export interface PaperQuoteArgs {
  providerEventId: string;
  outcomeIndex: PaperOutcome;
  direction: PaperDirection;
  /** Human units: USDC for buys, contracts for sells. */
  amount: number;
  /** The source the user's open position on this side was priced from: a
   *  venue position is quoted on that venue only, a Mantua or sportsbook
   *  one never moves to a venue. Null or absent: no open position. */
  pinned?: PaperMarketSource | null;
}

export interface PaperQuote {
  providerEventId: string;
  outcomeIndex: PaperOutcome;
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
  /** Whose price the fill was worked from; null when there is no fill. */
  marketSource: PaperMarketSource | null;
  /** The Polymarket slug or Kalshi event ticker, for a venue fill. */
  externalMarketId: string | null;
  externalMarketUrl: string | null;
  /** When the reference price was read; null for the sportsbook line,
   *  whose own time is not recorded. */
  priceTimestamp: string | null;
  matchConfidence: MatchConfidence | null;
  /** Mid to fill price before fees (venue) or the pool's price impact, bps. */
  estimatedSlippageBps: number | null;
  pricingMethod: PaperPricingMethod | null;
  /** Always paper: a quote here can never become an order. */
  executionMode: "paper";
  /** False for a sportsbook fill: a line nobody can trade at. */
  executablePrice: boolean;
  /** Whether Mantua has a tradable market for this side right now. */
  mantuaMarket: "active" | "none";
  /** Polymarket and Kalshi for this trade, when they were consulted. */
  comparableMarkets: ComparableMarket[];
  /** Plain words on where the price came from and what it does not show. */
  sourceNote: string | null;
  /** Buys: the stake spent is the most that can be lost. */
  maxLossUsdc: number | null;
  /** Buys: payout if the side wins, less what was spent. */
  potentialNetProfitUsdc: number | null;
}

/** The source fields of a quote with no fill. */
export const PAPER_QUOTE_NO_SOURCE = {
  marketSource: null,
  externalMarketId: null,
  externalMarketUrl: null,
  priceTimestamp: null,
  matchConfidence: null,
  estimatedSlippageBps: null,
  pricingMethod: null,
  executionMode: "paper",
  executablePrice: false,
  mantuaMarket: "none",
  comparableMarkets: [],
  sourceNote: null,
  maxLossUsdc: null,
  potentialNetProfitUsdc: null,
} as const satisfies Partial<PaperQuote>;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** What a buy can lose and win, from the fill itself. */
function buyOutcomes(direction: PaperDirection, fill: PaperFillMath) {
  return direction === "buy"
    ? {
        payoutIfWinUsdc: round2(fill.contracts),
        maxLossUsdc: round2(fill.usdc),
        potentialNetProfitUsdc: round2(fill.contracts - fill.usdc),
      }
    : { payoutIfWinUsdc: null, maxLossUsdc: null, potentialNetProfitUsdc: null };
}

export function outcomeLabelFor(event: PaperEventRead, outcomeIndex: PaperOutcome): string {
  if (outcomeIndex === 2) return "Draw";
  return `${outcomeIndex === 0 ? event.homeTeam : event.awayTeam} to win`;
}

/** The game as a line: soccer writes the home side first. */
export function paperMatchup(event: PaperEventRead): string {
  return event.threeWay
    ? `${event.homeTeam} v ${event.awayTeam}`
    : `${event.awayTeam} at ${event.homeTeam}`;
}

/** A side's sportsbook reference price: the schedule line's own number for
 *  that side, else the home line or its complement. A Draw has no price
 *  without its own line. */
export function sideBps(
  event: Pick<PaperEventRead, "homeWinProbabilityBps" | "lineBps">,
  outcomeIndex: PaperOutcome,
): number | null {
  if (event.lineBps) return event.lineBps[outcomeIndex];
  const homeBps = event.homeWinProbabilityBps;
  if (homeBps === null || outcomeIndex === 2) return null;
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
      ...PAPER_QUOTE_NO_SOURCE,
    };
  }
  const marketId = event.marketIds[args.outcomeIndex] ?? null;
  const pool = marketId ? await deps.pool(marketId) : null;
  const bookBps = sideBps(event, args.outcomeIndex);
  const referencePriceBps = pool?.priceBps ?? bookBps;
  const referenceSource: PaperFillSource | null =
    pool !== null ? "pool" : bookBps !== null ? "reference" : null;
  const common = {
    ...base,
    outcomeLabel: outcomeLabelFor(event, args.outcomeIndex),
    matchup: paperMatchup(event),
    league: event.league,
    eventStartsAt: event.startsAt.toISOString(),
    eventStatus: event.status,
    marketId,
    referencePriceBps,
    referenceSource,
  };
  let candidates: VenueCandidate[] = [];
  const comparables = (selected: OkCandidate | null = null): ComparableMarket[] =>
    candidates.map((c) => comparableRow(c, selected?.venue ?? null));
  const untradable = (tradable: PaperTradability, note: string | null = null): PaperQuote => ({
    ...common,
    tradable,
    fill: null,
    fillSource: null,
    priceImpactBps: null,
    depthUsdc: pool?.depthUsdc ?? null,
    payoutIfWinUsdc: null,
    note,
    ...PAPER_QUOTE_NO_SOURCE,
    comparableMarkets: comparables(),
  });

  // A Draw exists only where the game has three outcomes.
  if (args.outcomeIndex === 2 && !event.threeWay) {
    return untradable({
      ok: false,
      code: "unpriced",
      reason: "This game has no Draw market: one side or the other wins it.",
    });
  }
  const amountError = validatePaperAmount(args.direction, args.amount);
  if (amountError) return untradable({ ok: false, code: "unpriced", reason: amountError });
  // The window first, whatever prices it: a closed game is closed.
  const window = paperTradability(
    { status: event.status, startsAtMs: event.startsAt.getTime(), priceBps: 0 },
    nowMs,
  );
  if (!window.ok) return untradable(window);

  const pinned = args.pinned ?? null;
  const readVenues = async (only: "polymarket" | "kalshi" | null): Promise<void> => {
    if (!deps.venues) return;
    // The Draw was refused above when the game has none (D-183).
    const outcomeIndex = args.outcomeIndex;
    // A read that throws is not a price: the next tier decides.
    const read: PaperVenueRead | null = await deps.venues(event).catch(() => null);
    if (!read) return;
    candidates = venueCandidates(
      event,
      read,
      {
        outcomeIndex,
        direction: args.direction,
        amount: args.amount,
        nowMs,
      },
      only,
    );
  };
  const venueQuote = (c: OkCandidate, note: string | null): PaperQuote => ({
    ...common,
    referencePriceBps: c.referenceBps,
    referenceSource: "venue",
    tradable: { ok: true },
    fill: c.fill,
    fillSource: "venue",
    // The book beyond the best price is not read: no impact, no depth.
    priceImpactBps: null,
    depthUsdc: null,
    note,
    marketSource: c.venue,
    externalMarketId: c.externalMarketId,
    externalMarketUrl: c.url,
    priceTimestamp: c.priceTimestamp,
    matchConfidence: c.matchConfidence,
    estimatedSlippageBps: c.estimatedSlippageBps,
    pricingMethod: "order_book",
    executionMode: "paper",
    executablePrice: true,
    mantuaMarket: "none",
    comparableMarkets: comparables(c),
    sourceNote: `There is no active Mantua market for this game. Simulated at ${c.label}'s best ${
      args.direction === "buy" ? "ask" : "bid"
    } with ${c.label}'s fee${
      c.feeConfirmed ? "" : " (rate as recorded, not confirmed first-hand)"
    }. The order book beyond that price was not read, so depth is unknown and a larger real order could fill worse.`,
    ...buyOutcomes(args.direction, c.fill),
  });

  // A position opened on a venue is priced on that venue until it closes.
  if (isVenueSource(pinned)) {
    await readVenues(pinned);
    const c = selectVenue(candidates, args.direction);
    if (c) return venueQuote(c, null);
    const why = candidates.at(0);
    return untradable({
      ok: false,
      code: "unpriced",
      reason: `This paper position is priced from ${
        pinned === "kalshi" ? "Kalshi" : "Polymarket"
      }, and that market cannot be used right now. ${
        why && why.status !== "ok" ? why.reason : "It could not be read."
      }`,
    });
  }

  let fill: PaperFillMath | null = null;

  let poolPriceUsable = true;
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
    } catch (err) {
      if (err instanceof MarketClosedError) {
        return untradable({ ok: false, code: "closed", reason: err.message });
      }
      if (err instanceof MarketDataOutageError && args.direction === "buy") {
        return untradable({ ok: false, code: "closed", reason: err.message });
      }
      if (
        err instanceof NoMarketError ||
        err instanceof MarketsNotDeployedError ||
        err instanceof MarketUnfundedError
      ) {
        // D-189: an unfunded pool's price is no price anyone can trade at;
        // the fallback below prices from the line, never from it.
        if (err instanceof MarketUnfundedError) poolPriceUsable = false;
        note = "No tradable pool for this market yet; priced from the reference line.";
      } else {
        note = `Pool quote unavailable (${err instanceof Error ? err.message : String(err)}); priced from the reference line.`;
      }
    }
  }
  if (fill) {
    // A pool fill always had a pool price or a line to open the window.
    const refBps = referencePriceBps ?? fill.fillPriceBps;
    const priceImpactBps =
      args.direction === "buy" ? fill.fillPriceBps - refBps : refBps - fill.fillPriceBps;
    return {
      ...common,
      referencePriceBps: refBps,
      referenceSource: referenceSource ?? "pool",
      tradable: { ok: true },
      fill,
      fillSource: "pool",
      priceImpactBps,
      depthUsdc: pool?.depthUsdc ?? null,
      note,
      ...PAPER_QUOTE_NO_SOURCE,
      marketSource: "mantua",
      priceTimestamp: quotedAt,
      estimatedSlippageBps: priceImpactBps,
      pricingMethod: "pool_quote",
      executablePrice: true,
      mantuaMarket: "active",
      ...buyOutcomes(args.direction, fill),
    };
  }

  // No usable Mantua pool: the best matched outside market, if any.
  if (pinned === null) {
    await readVenues(null);
    const c = selectVenue(candidates, args.direction);
    if (c) return venueQuote(c, note);
  }

  // Last resort: the sportsbook line. Indicative, never executable.
  const lineBps = poolPriceUsable ? referencePriceBps : bookBps;
  if (lineBps === null) {
    const tried = candidates
      .filter((c) => c.status !== "ok")
      .map((c) => c.reason)
      .join(" ");
    return untradable({
      ok: false,
      code: "unpriced",
      reason:
        candidates.length > 0
          ? `This game has no price yet: no active Mantua market, no sportsbook line, and no usable market on Polymarket or Kalshi. ${tried}`
          : "This game has no price yet.",
    });
  }
  fill = referenceFill(args.direction, args.amount, lineBps);
  return {
    ...common,
    ...(poolPriceUsable
      ? {}
      : { referencePriceBps: lineBps, referenceSource: "reference" as const }),
    tradable: { ok: true },
    fill,
    fillSource: "reference",
    priceImpactBps: null,
    depthUsdc: pool?.depthUsdc ?? null,
    note,
    ...PAPER_QUOTE_NO_SOURCE,
    marketSource: "sportsbook",
    pricingMethod: "indicative",
    comparableMarkets: comparables(),
    sourceNote:
      candidates.length > 0
        ? "There is no active Mantua market for this game and no usable market on Polymarket or Kalshi. Priced from the sportsbook consensus line with the vig removed: indicative only, not a price anyone can trade at."
        : "Priced from the sportsbook consensus line with the vig removed: indicative only, not a price anyone can trade at.",
    ...buyOutcomes(args.direction, fill),
  };
}
