/**
 * Paper trading with no Mantua market (owner's spec 2026-12-13, D-182):
 * the matched Polymarket and Kalshi markets as the price of a simulated
 * fill. Pure: the venue listings, the read time and the fee rule come in.
 *
 * Rules carried here:
 *   - Only the same contract. A reference is the moneyline for the same
 *     two teams and the same game. An NFL one settles on the winner with a
 *     tie paid at half. Another league's (D-183) settles by its sport's own
 *     rule, the one Mantua's paper settlement uses: a soccer game on its
 *     result after regular time, with the Draw its own market. A spread, a
 *     total or any other settlement rule is refused.
 *   - Only a price that could be traded. The fill is the venue's best ask
 *     (buy) or best bid (sell) with the venue's recorded fee on top. A
 *     missing ask, a placeholder book, a venue not taking orders, a read
 *     older than two minutes or a game in a different state is refused.
 *   - Nothing is made up. The order book beyond the best price is not
 *     read, so depth is never stated; a stake larger than the liquidity
 *     Polymarket reports is refused rather than filled at a guess.
 *   - One venue fills. With both matched, the better all-in price wins and
 *     is named; two prices are never averaged.
 */

import { sideBook } from "../aggregator/aggregate.ts";
import { takerFeeUsd, venueFeeRule, type VenueFeeRule } from "../aggregator/venue-fees.ts";
import type { PaperMarketSource } from "../../db/schema/paper.ts";
import { isScheduleLeagueId } from "../schedule/registry.ts";
import { venueNameFits } from "../schedule/venue-games.ts";
import { easternDate, phaseOf } from "../sports/kickoff-context.ts";
import {
  VENUE_LABEL,
  canonicalAbbr,
  nicknameOf,
  synchronized,
  type Venue,
  type VenueGame,
} from "../sports/prediction-markets.ts";
import { usdc6, type PaperDirection, type PaperFillMath } from "./paper-core.ts";

/** A read older than this is not a price (the readers cache for a minute). */
export const MAX_VENUE_PRICE_AGE_MS = 120_000;
/** A book wider than this is a placeholder, not a quote (the Kalshi reader's own rule). */
export const MAX_VENUE_SPREAD_BPS = 1_000;
/** Polymarket carries the kickoff; the match holds within three hours of ours. */
export const VENUE_KICKOFF_TOLERANCE_MS = 3 * 3_600_000;

export type ExternalMarketType = "moneyline" | "spread" | "total";
/** winner_tie_half: pays 1 if the team wins (overtime included), 0.50 on a tie.
 *  sport_rule: pays 1 if the side wins by the sport's own rule (a soccer
 *  game's result after regular time, the Draw included), else 0. */
export type ExternalSettlement = "winner_tie_half" | "sport_rule" | "other";
export type MatchConfidence = "teams_and_kickoff" | "teams_and_date";

/** One outside contract offered as the reference for a game. */
export interface ExternalReference {
  venue: Venue;
  marketType: ExternalMarketType;
  settlement: ExternalSettlement;
  game: VenueGame;
}

/** The game as Mantua's schedule has it. */
export interface PaperVenueEvent {
  /** The game's league; the NFL when absent. */
  league?: string | null;
  homeTeam: string;
  awayTeam: string;
  homeTeamKey?: string | null;
  awayTeamKey?: string | null;
  startsAt: Date;
  status: string;
}

/** What the readers returned for one game: each venue's match, or why not. */
export interface PaperVenueRead {
  polymarket: VenueGame | null;
  kalshi: VenueGame | null;
  /** False when the venue could not be read at all (its note says why). */
  listed: Record<Venue, boolean>;
  notes: Partial<Record<Venue, string>>;
  /** When the venues were read, unix ms; null when the reader did not say. */
  readAtMs: number | null;
}

/** The moneyline the free readers return, as a reference. Off the NFL the
 *  readers list each league's own game markets, which settle by the
 *  sport's rule (phase 10's readers, `lib/schedule/venue-games.ts`). */
export function moneylineReference(
  game: VenueGame,
  league: string | null = null,
): ExternalReference {
  return {
    venue: game.venue,
    marketType: "moneyline",
    settlement: isScheduleLeagueId(league) ? "sport_rule" : "winner_tie_half",
    game,
  };
}

export type MatchRejection =
  | "market_type"
  | "settlement"
  | "teams"
  | "kickoff"
  | "status"
  | "game_state"
  | "stale";

export type MatchCheck =
  | { ok: true; confidence: MatchConfidence }
  | { ok: false; code: MatchRejection; reason: string };

const abbrOf = (key: string | null | undefined): string | null => {
  const a = key?.split(":").at(1);
  return a ? canonicalAbbr(a) : null;
};

/**
 * Is this outside contract the same bet as the game's moneyline, and is
 * its price current? Every check is its own refusal, in the spec's order:
 * market type, settlement, teams, date and kickoff, status, freshness.
 */
export function validateExternalMatch(
  event: PaperVenueEvent,
  ref: ExternalReference,
  ctx: { nowMs: number; readAtMs: number | null },
): MatchCheck {
  const label = VENUE_LABEL[ref.venue];
  const g = ref.game;
  if (ref.marketType !== "moneyline") {
    return {
      ok: false,
      code: "market_type",
      reason: `The ${label} market is a ${ref.marketType}, not the moneyline.`,
    };
  }
  const schedule = isScheduleLeagueId(event.league ?? null);
  if (ref.settlement !== (schedule ? "sport_rule" : "winner_tie_half")) {
    return {
      ok: false,
      code: "settlement",
      reason: `The ${label} market settles by different rules.`,
    };
  }
  let confidence: MatchConfidence;
  if (schedule) {
    // Off the NFL the venues name teams their own way: both names must fit
    // (the start or the end of the stored name), and the time must agree.
    if (
      !venueNameFits(event.homeTeam, g.homeLabel) ||
      !venueNameFits(event.awayTeam, g.awayLabel)
    ) {
      return { ok: false, code: "teams", reason: `The ${label} market is for different teams.` };
    }
    if (g.gameStartUtc !== null) {
      if (
        Math.abs(Date.parse(g.gameStartUtc) - event.startsAt.getTime()) > VENUE_KICKOFF_TOLERANCE_MS
      ) {
        return {
          ok: false,
          code: "kickoff",
          reason: `The ${label} market has a different start time.`,
        };
      }
      confidence = "teams_and_kickoff";
    } else {
      if (g.gameDateEastern !== easternDate(event.startsAt)) {
        return {
          ok: false,
          code: "kickoff",
          reason: `The ${label} market is for a different date.`,
        };
      }
      confidence = "teams_and_date";
    }
  } else if (ref.venue === "polymarket") {
    if (
      g.homeLabel.toLowerCase() !== nicknameOf(event.homeTeam) ||
      g.awayLabel.toLowerCase() !== nicknameOf(event.awayTeam)
    ) {
      return { ok: false, code: "teams", reason: `The ${label} market is for different teams.` };
    }
    if (
      g.gameStartUtc === null ||
      Math.abs(Date.parse(g.gameStartUtc) - event.startsAt.getTime()) > VENUE_KICKOFF_TOLERANCE_MS
    ) {
      return {
        ok: false,
        code: "kickoff",
        reason: `The ${label} market has a different kickoff time.`,
      };
    }
    confidence = "teams_and_kickoff";
  } else {
    const home = abbrOf(event.homeTeamKey);
    const away = abbrOf(event.awayTeamKey);
    if (
      home === null ||
      away === null ||
      canonicalAbbr(g.homeLabel) !== home ||
      canonicalAbbr(g.awayLabel) !== away
    ) {
      return { ok: false, code: "teams", reason: `The ${label} market is for different teams.` };
    }
    if (g.gameDateEastern !== easternDate(event.startsAt)) {
      return { ok: false, code: "kickoff", reason: `The ${label} market is for a different date.` };
    }
    // Kalshi publishes the date and no kickoff time.
    confidence = "teams_and_date";
  }
  if (!g.acceptingOrders) {
    return { ok: false, code: "status", reason: `${label} is not taking orders on this market.` };
  }
  const hours = (event.startsAt.getTime() - ctx.nowMs) / 3_600_000;
  if (synchronized(g, phaseOf(event.status, hours)) === null) {
    return {
      ok: false,
      code: "game_state",
      reason: `The ${label} market and Mantua's schedule disagree on whether the game has started.`,
    };
  }
  if (ctx.readAtMs === null) {
    return { ok: false, code: "stale", reason: `The ${label} price has no read time.` };
  }
  const age = ctx.nowMs - ctx.readAtMs;
  if (age > MAX_VENUE_PRICE_AGE_MS || age < -MAX_VENUE_PRICE_AGE_MS) {
    return {
      ok: false,
      code: "stale",
      reason: `The ${label} price is ${String(Math.round(age / 1000))} seconds old, past the two minute limit.`,
    };
  }
  return { ok: true, confidence };
}

type FeeParams = Extract<VenueFeeRule, { available: true }>["params"];

/**
 * A buy at the venue's ask with its fee on top, sized so the total stays
 * inside the stake. Kalshi sells whole contracts, Polymarket hundredths.
 * Null when the stake buys less than one unit.
 */
export function venueBuyFill(
  venue: Venue,
  stakeUsd: number,
  askBps: number,
  params: FeeParams,
): PaperFillMath | null {
  const step = venue === "kalshi" ? 100 : 1;
  const price = askBps / 10_000;
  const stakeCents = Math.round(stakeUsd * 100);
  const numerator = stakeCents * 10_000;
  let hundredths = (numerator - (numerator % askBps)) / askBps;
  hundredths -= hundredths % step;
  while (hundredths > 0) {
    // hundredths × bps is millionths of a dollar: exact.
    const notional = (hundredths * askBps) / 1_000_000;
    const fee = takerFeeUsd(params, hundredths / 100, price);
    const total = notional + fee;
    if (total <= stakeUsd + 1e-9) {
      const contracts = hundredths / 100;
      return {
        usdc: usdc6(total),
        contracts,
        feeUsdc: usdc6(fee),
        fillPriceBps: Math.round((total / contracts) * 10_000),
      };
    }
    const overUnits = Math.ceil(((total - stakeUsd) / price) * 100);
    hundredths -= Math.max(step, Math.ceil(overUnits / step) * step);
  }
  return null;
}

/** A sell at the venue's bid, its fee taken from the proceeds. */
export function venueSellFill(
  contracts: number,
  bidBps: number,
  params: FeeParams,
): PaperFillMath | null {
  const price = bidBps / 10_000;
  const gross = contracts * price;
  const fee = takerFeeUsd(params, contracts, price);
  const net = gross - fee;
  if (!(net > 0)) return null;
  return {
    usdc: usdc6(net),
    contracts: usdc6(contracts),
    feeUsdc: usdc6(fee),
    fillPriceBps: Math.round((net / contracts) * 10_000),
  };
}

export interface VenueVolume {
  value: number;
  unit: "usd" | "contracts";
}

export type CandidateCode =
  | MatchRejection
  | "no_price"
  | "wide_book"
  | "liquidity"
  | "fee"
  | "size"
  | "none";

export type VenueCandidate =
  | {
      venue: Venue;
      label: string;
      status: "ok";
      externalMarketId: string;
      title: string;
      url: string;
      matchConfidence: MatchConfidence;
      bidBps: number | null;
      askBps: number | null;
      /** The side's quoted price, bps: the reference price of the fill. */
      referenceBps: number;
      spreadBps: number | null;
      volume: VenueVolume | null;
      liquidityUsd: number | null;
      /** ISO time the price was read. */
      priceTimestamp: string;
      fill: PaperFillMath;
      /** Mid to fill price before fees, bps; null without both sides of the book. */
      estimatedSlippageBps: number | null;
      /** False when the fee rate was not read first-hand from the venue. */
      feeConfirmed: boolean;
    }
  | {
      venue: Venue;
      label: string;
      status: "rejected" | "no_market" | "unavailable";
      code: CandidateCode;
      reason: string;
      externalMarketId: string | null;
      askBps: number | null;
      volume: VenueVolume | null;
    };

const VENUES: readonly Venue[] = ["polymarket", "kalshi"];

const volumeOf = (g: VenueGame): VenueVolume | null =>
  g.volumeUsd === null
    ? null
    : { value: g.volumeUsd, unit: g.venue === "kalshi" ? "contracts" : "usd" };

export interface CandidateArgs {
  /** 0 home, 1 away, 2 the Draw (a soccer game only). */
  outcomeIndex: 0 | 1 | 2;
  direction: PaperDirection;
  /** USDC for buys, contracts for sells. */
  amount: number;
  nowMs: number;
}

/** One venue's answer for this trade: a fill, or the reason there is none. */
export function venueCandidate(
  event: PaperVenueEvent,
  venue: Venue,
  read: PaperVenueRead,
  args: CandidateArgs,
  feeRule: (venue: Venue, asOfMs: number) => VenueFeeRule = venueFeeRule,
): VenueCandidate {
  const label = VENUE_LABEL[venue];
  const none = { venue, label, externalMarketId: null, askBps: null, volume: null };
  if (!read.listed[venue]) {
    const why = read.notes[venue];
    return {
      ...none,
      status: "unavailable",
      code: "none",
      reason: `${label} could not be read just now${why ? ` (${why})` : ""}.`,
    };
  }
  const game = read[venue];
  if (!game) {
    return {
      ...none,
      status: "no_market",
      code: "none",
      reason: `No matching market on ${label} for this game.`,
    };
  }
  const side = args.outcomeIndex === 0 ? "home" : args.outcomeIndex === 1 ? "away" : "draw";
  if (side === "draw" && game.drawBps === undefined) {
    return {
      ...none,
      status: "no_market",
      code: "none",
      reason: `No Draw market on ${label} for this game.`,
    };
  }
  const book = sideBook(game, side);
  const shown = {
    venue,
    label,
    externalMarketId: game.id,
    askBps: book.askBps,
    volume: volumeOf(game),
  };
  const reject = (code: CandidateCode, reason: string): VenueCandidate => ({
    ...shown,
    status: "rejected",
    code,
    reason,
  });

  const match = validateExternalMatch(event, moneylineReference(game, event.league ?? null), {
    nowMs: args.nowMs,
    readAtMs: read.readAtMs,
  });
  if (!match.ok) return reject(match.code, match.reason);

  const priceBps = args.direction === "buy" ? book.askBps : book.bidBps;
  const sideWord = args.direction === "buy" ? "ask" : "bid";
  if (priceBps === null || !(priceBps > 0) || !(priceBps < 10_000)) {
    return reject(
      "no_price",
      `${label} returned no ${sideWord} for ${side === "draw" ? "the Draw" : "this team"}.`,
    );
  }
  const spreadBps =
    book.bidBps !== null && book.askBps !== null ? Math.abs(book.askBps - book.bidBps) : null;
  if (spreadBps !== null && spreadBps > MAX_VENUE_SPREAD_BPS) {
    return reject(
      "wide_book",
      `The ${label} bid and ask are ${(spreadBps / 100).toFixed(0)} cents apart: not a price to fill at.`,
    );
  }
  const stakeUsd = args.direction === "buy" ? args.amount : (args.amount * priceBps) / 10_000;
  if (game.liquidityUsd !== null && stakeUsd > game.liquidityUsd) {
    return reject(
      "liquidity",
      `This trade is larger than the $${game.liquidityUsd.toFixed(0)} of liquidity ${label} reports.`,
    );
  }
  const rule = feeRule(venue, args.nowMs);
  if (!rule.available) {
    return reject("fee", `No ${label} fee schedule to work the cost with (${rule.reason}).`);
  }
  const fill =
    args.direction === "buy"
      ? venueBuyFill(venue, args.amount, priceBps, rule.params)
      : venueSellFill(args.amount, priceBps, rule.params);
  if (!fill) {
    return reject(
      "size",
      args.direction === "buy"
        ? `The stake is smaller than one ${label} contract at this price.`
        : `The sale would not cover the ${label} fee.`,
    );
  }
  const midBps =
    book.bidBps !== null && book.askBps !== null
      ? Math.round((book.bidBps + book.askBps) / 2)
      : null;
  return {
    venue,
    label,
    status: "ok",
    externalMarketId: game.id,
    title: game.title,
    url: game.url,
    matchConfidence: match.confidence,
    bidBps: book.bidBps,
    askBps: book.askBps,
    referenceBps:
      midBps ??
      (side === "home" ? game.homeBps : side === "away" ? game.awayBps : (game.drawBps ?? 0)),
    spreadBps,
    volume: volumeOf(game),
    liquidityUsd: game.liquidityUsd,
    // validateExternalMatch refuses a null read time.
    priceTimestamp: new Date(read.readAtMs ?? args.nowMs).toISOString(),
    fill,
    estimatedSlippageBps: midBps === null ? null : Math.abs(priceBps - midBps),
    feeConfirmed: rule.summary.ratesConfirmed,
  };
}

/** Both venues' answers, Polymarket then Kalshi; `only` asks one venue. */
export function venueCandidates(
  event: PaperVenueEvent,
  read: PaperVenueRead,
  args: CandidateArgs,
  only: Venue | null = null,
  feeRule: (venue: Venue, asOfMs: number) => VenueFeeRule = venueFeeRule,
): VenueCandidate[] {
  return VENUES.filter((v) => only === null || v === only).map((v) =>
    venueCandidate(event, v, read, args, feeRule),
  );
}

export type OkCandidate = Extract<VenueCandidate, { status: "ok" }>;

/**
 * The venue that fills: the lowest all-in price for a buy, the highest net
 * price for a sell. One venue's own price, never a blend; on an exact tie
 * the first listed (Polymarket) fills.
 */
export function selectVenue(
  candidates: readonly VenueCandidate[],
  direction: PaperDirection,
): OkCandidate | null {
  let best: OkCandidate | null = null;
  for (const c of candidates) {
    if (c.status !== "ok") continue;
    if (
      best === null ||
      (direction === "buy"
        ? c.fill.fillPriceBps < best.fill.fillPriceBps
        : c.fill.fillPriceBps > best.fill.fillPriceBps)
    ) {
      best = c;
    }
  }
  return best;
}

/** One row of the "comparable markets" a paper quote shows. */
export interface ComparableMarket {
  source: PaperMarketSource;
  label: string;
  status: "selected" | "available" | "rejected" | "no_market" | "unavailable";
  externalMarketId: string | null;
  /** The ask for the team, bps; null when none was returned. */
  yesAskBps: number | null;
  volume: VenueVolume | null;
  /** The all-in simulated price for this trade, bps, where a fill was worked. */
  allInPriceBps: number | null;
  /** Why this row was not used, or what it is. */
  note: string | null;
}

export function comparableRow(c: VenueCandidate, selected: Venue | null): ComparableMarket {
  if (c.status === "ok") {
    return {
      source: c.venue,
      label: c.label,
      status: c.venue === selected ? "selected" : "available",
      externalMarketId: c.externalMarketId,
      yesAskBps: c.askBps,
      volume: c.volume,
      allInPriceBps: c.fill.fillPriceBps,
      note: c.feeConfirmed
        ? null
        : `${c.label}'s fee rate is as recorded, not confirmed first-hand.`,
    };
  }
  return {
    source: c.venue,
    label: c.label,
    status: c.status,
    externalMarketId: c.externalMarketId,
    yesAskBps: c.askBps,
    volume: c.volume,
    allInPriceBps: null,
    note: c.reason,
  };
}

/** Is this source an outside prediction market? */
export function isVenueSource(s: PaperMarketSource | null | undefined): s is Venue {
  return s === "polymarket" || s === "kalshi";
}

export const SOURCE_LABEL: Record<PaperMarketSource, string> = {
  mantua: "Mantua",
  polymarket: "Polymarket",
  kalshi: "Kalshi",
  sportsbook: "Sportsbook consensus",
};

/**
 * Why a fill at `quoteSource` cannot join a position held at `heldSource`,
 * or null when it can. A venue position trades only at its own venue, and
 * a Mantua or sportsbook position never takes a venue price.
 */
export function sourceConflict(
  heldSource: PaperMarketSource,
  quoteSource: PaperMarketSource,
): string | null {
  if (heldSource === quoteSource) return null;
  if (!isVenueSource(heldSource) && !isVenueSource(quoteSource)) return null;
  return `This paper position is priced from ${SOURCE_LABEL[heldSource]}; it cannot be traded at a ${SOURCE_LABEL[quoteSource]} price.`;
}
