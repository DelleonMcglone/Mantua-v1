/**
 * Market aggregator — the fees of a trade on each platform.
 *
 * Polymarket and Kalshi: the stored, sourced schedules in
 * `docs/venues/fee-schedules/` read through Task 016's own schedule code
 * (`scheduleAt`, `paramsFor`, `fillFee`); nothing about a rate lives in
 * this file. The two data files are imported, not read from disk, because
 * the deployed server is one bundle and `docs/` is not shipped beside it.
 * Mantua: the pool's own quote (the trade ticket's read), passed in.
 *
 * Pure.
 */
import kalshiDoc from "../../../../docs/venues/fee-schedules/kalshi.json" with { type: "json" };
import polymarketDoc from "../../../../docs/venues/fee-schedules/polymarket.json" with { type: "json" };
import { fillFee } from "../costs/fees.ts";
import {
  fileVersion,
  paramsFor,
  scheduleAt,
  type FeeParams,
  type FeeVersion,
} from "../costs/schedule.ts";
import { MAX_RATE_PIPS, MIN_RATE_PIPS } from "../sports/market-fee.ts";
import { VENUE_LABEL, type Venue } from "../sports/prediction-markets.ts";
import type { FeeSummary, StakeCost } from "./types.ts";

/** Kalshi's recorded rule rounds a fee UP to its decimals; Polymarket rounds to nearest. */
type AggregatorFeeParams = FeeParams & { rounding?: string };

interface ScheduleDoc {
  versions: Record<string, unknown>[];
}

/** The same mapping as Task 016's `fileVersions`, over an imported file:
 *  the review status is the file's own, never assumed here. */
function versionsOf(doc: ScheduleDoc): FeeVersion[] {
  return doc.versions.map(fileVersion).sort((a, b) => a.validFrom - b.validFrom);
}

/** The document a version's rates came from, when the file names one. */
function rateSourceOf(v: FeeVersion): string | null {
  const src = (v as unknown as { ratesSource?: { url?: unknown } }).ratesSource;
  return typeof src?.url === "string" && src.url.startsWith("https://") ? src.url : null;
}

const VERSIONS: Record<Venue, FeeVersion[]> = {
  polymarket: versionsOf(polymarketDoc),
  kalshi: versionsOf(kalshiDoc),
};

/** The fee type of an NFL game market on each venue, as the venue's API names it. */
export const NFL_GAME_FEE_TYPE: Record<Venue, string> = {
  polymarket: "sports_fees_v3",
  kalshi: "quadratic_with_maker_fees",
};

export type VenueFeeRule =
  | {
      available: true;
      venue: Venue;
      version: number;
      params: AggregatorFeeParams;
      summary: FeeSummary;
    }
  | { available: false; venue: Venue; reason: string };

const pct = (rate: number): string => `${String(Math.round(rate * 10_000) / 100)}%`;

/**
 * The fee rule in force on a venue at `asOfMs` for an NFL game market.
 * @param versions injectable for tests; the stored schedules by default
 */
export function venueFeeRule(
  venue: Venue,
  asOfMs: number,
  versions: readonly FeeVersion[] = VERSIONS[venue],
): VenueFeeRule {
  const v = scheduleAt(versions, asOfMs);
  if (!v) return { available: false, venue, reason: "no fee schedule on record for this date" };
  const fp = paramsFor(v, NFL_GAME_FEE_TYPE[venue]);
  if (!fp.ok) return { available: false, venue, reason: fp.reason };
  const params = fp.params as AggregatorFeeParams;
  const up = params.rounding === "up";
  const rounding = up
    ? `rounded up to the next ${params.roundDecimals === 2 ? "cent" : `${String(params.roundDecimals)} decimals`}`
    : `rounded to ${String(params.roundDecimals)} decimals`;
  // Only a reviewed version's rates are stated as fact. An unverified one
  // (rates not read first-hand) or a detected one (awaiting review) says so
  // in the rule itself, not only in a caveat a reader may skip.
  const confirmed = v.review === "reviewed";
  const maker =
    params.takerOnly || params.makerRate === 0
      ? "resting (maker) orders pay nothing"
      : `resting (maker) orders pay the same formula at ${pct(params.makerRate)}`;
  const formula = `Taker fee = contracts × ${pct(params.takerRate)} × price × (1 − price), ${rounding}; ${maker}`;
  const verification = (v as unknown as { verification?: unknown }).verification;
  const unconfirmedWhy =
    v.review === "detected"
      ? `${VENUE_LABEL[venue]} changed its published fee parameters and the new version has not been reviewed`
      : `the rates were not read first-hand from ${VENUE_LABEL[venue]}'s fee schedule`;
  return {
    available: true,
    venue,
    version: v.version,
    params,
    summary: {
      rule: confirmed
        ? `${formula}.`
        : `Not confirmed (${unconfirmedWhy}). As recorded: ${formula}.`,
      sources: v.sources.map((s) => s.url),
      scheduleVersion: v.version,
      ratesConfirmed: confirmed,
      rateSource: rateSourceOf(v),
      caveat: typeof verification === "string" ? verification : confirmed ? null : unconfirmedWhy,
    },
  };
}

/**
 * A fee rounded UP, in whole numbers only: contracts in hundredths, the
 * rate in millionths, the price in basis points. Floating point would lift
 * a fee that is already a whole cent (7 × 0.25 = 1.7500000000000002).
 */
function feeRoundedUpUsd(
  params: AggregatorFeeParams,
  contractsHundredths: number,
  priceBps: number,
): number {
  const k = 10n ** BigInt(params.roundDecimals);
  const ratePpm = BigInt(Math.round(params.takerRate * 1_000_000));
  // dollars = (c/100) × (rate/1e6) × (p/1e4) × ((1e4 − p)/1e4)
  const n = BigInt(contractsHundredths) * ratePpm * BigInt(priceBps) * BigInt(10_000 - priceBps);
  const d = 10n ** 16n;
  const units = (n * k + d - 1n) / d;
  return Number(units) / Number(k);
}

/** A taker's fee in USD for `contracts` at `price` under a venue's parameters. */
export function takerFeeUsd(params: AggregatorFeeParams, contracts: number, price: number): number {
  if (!(contracts > 0) || !(price > 0) || !(price < 1)) return 0;
  if (params.rounding !== "up") return fillFee(params, contracts, price, "taker");
  return feeRoundedUpUsd(params, Math.round(contracts * 100), Math.round(price * 10_000));
}

const r2 = (x: number): number => Math.round(x * 100) / 100;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const r5 = (x: number): number => Math.round(x * 100_000) / 100_000;
const money = (x: number): string => `$${x.toFixed(2).replace(/\.00$/, "")}`;

/** How the all-in total sits against the stake, in words that are true either way. */
function againstStake(totalUsd: number, stakeUsd: number): string {
  const diffCents = Math.round((totalUsd - stakeUsd) * 100);
  if (diffCents === 0) return `the total equals the ${money(stakeUsd)} stake`;
  return `the total is ${money(Math.abs(diffCents) / 100)} ${diffCents > 0 ? "over" : "under"} the ${money(stakeUsd)} stake`;
}

/**
 * What a stake buys on an order-book venue at one price, fee on top: the
 * stake sets how many contracts are bought, and the fee is charged in
 * addition, so the total can come out under or over the stake.
 * Kalshi sells whole contracts; Polymarket fractions (kept to 2 decimals).
 * Contracts are counted in whole numbers (cents over basis points), never
 * by dividing floats: 7 / 0.07 is 99.99999999999999.
 * @param priceBps the price per contract the order is worked at, basis points
 */
export function orderBookStakeCost(input: {
  venue: Venue;
  stakeUsd: number;
  priceBps: number | null;
  priceBasis: "ask" | "quoted price";
  params: AggregatorFeeParams;
}): StakeCost {
  const { venue, stakeUsd, priceBasis, params } = input;
  const priceBps = input.priceBps === null ? null : Math.round(input.priceBps);
  if (priceBps === null || !(priceBps > 0) || !(priceBps < 10_000)) {
    return { available: false, reason: "no usable price was returned for this side" };
  }
  const whole = venue === "kalshi";
  const stakeCents = Math.round(stakeUsd * 100);
  // contracts = stake / price; in hundredths = stakeCents × 10,000 / priceBps.
  const numerator = stakeCents * 10_000;
  let hundredths = (numerator - (numerator % priceBps)) / priceBps;
  if (whole) hundredths -= hundredths % 100;
  if (!(hundredths > 0)) {
    return { available: false, reason: "the stake is smaller than one contract at this price" };
  }
  const contracts = hundredths / 100;
  const price = priceBps / 10_000;
  // hundredths × bps is millionths of a dollar: exact.
  const notionalUsd = (hundredths * priceBps) / 1_000_000;
  const feeUsd =
    params.rounding === "up"
      ? feeRoundedUpUsd(params, hundredths, priceBps)
      : takerFeeUsd(params, contracts, price);
  const totalUsd = r5(notionalUsd + feeUsd);
  return {
    available: true,
    stakeUsd,
    contracts,
    priceUsed: price,
    priceBasis,
    notionalUsd: r2(notionalUsd),
    feeUsd,
    totalUsd: r2(totalUsd),
    effectivePrice: r4(totalUsd / contracts),
    note: `${whole ? "Whole contracts only. " : ""}The stake sets how many contracts are bought (${money(r2(notionalUsd))} worth) and the fee is charged on top, so ${againstStake(r2(totalUsd), stakeUsd)}.`,
  };
}

/** What Mantua's pool returned for buying the side with the stake. */
export interface MantuaQuote {
  /** YES tokens out, raw (6 decimals). */
  amountOutRaw: string;
  /** The pool fee inside the stake, USDC raw (6 decimals). */
  feeUsdcRaw: string;
  /** The dynamic rate the pool applied, pips (1_000_000 = 100%). */
  ratePips: number;
}

/** Mantua's cost for the stake: the fee is taken from the stake, not added. */
export function mantuaStakeCost(stakeUsd: number, q: MantuaQuote): StakeCost {
  const contracts = Number(q.amountOutRaw) / 1e6;
  const feeUsd = Number(q.feeUsdcRaw) / 1e6;
  if (!(contracts > 0) || !Number.isFinite(feeUsd)) {
    return { available: false, reason: "Mantua's pool returned no fill for this stake" };
  }
  return {
    available: true,
    stakeUsd,
    contracts: r4(contracts),
    priceUsed: r4((stakeUsd - feeUsd) / contracts),
    priceBasis: "pool quote",
    notionalUsd: r2(stakeUsd - feeUsd),
    feeUsd: r5(feeUsd),
    totalUsd: r2(stakeUsd),
    effectivePrice: r4(stakeUsd / contracts),
    note: `Mantua's pool quote for this exact stake, price impact included; the fee (rate ${pct(q.ratePips / 1_000_000)} now) comes out of the stake, so the total is the stake.`,
  };
}

/** Mantua's fee rule (D-105): the rate bounds are the contract's, mirrored in market-fee.ts. */
export const MANTUA_FEE_SUMMARY: FeeSummary = {
  rule: `Pool fee = contracts × rate × price × (1 − price); the rate moves between ${pct(MIN_RATE_PIPS / 1_000_000)} and ${pct(MAX_RATE_PIPS / 1_000_000)} with the pool's conditions and is quoted before every trade.`,
  sources: ["Mantua's pool contract (the same quote the trade ticket shows)"],
  scheduleVersion: null,
  ratesConfirmed: true,
  rateSource: null,
  caveat: null,
};
