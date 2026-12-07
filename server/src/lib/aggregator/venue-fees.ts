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
import { paramsFor, scheduleAt, type FeeParams, type FeeVersion } from "../costs/schedule.ts";
import { MAX_RATE_PIPS, MIN_RATE_PIPS } from "../sports/market-fee.ts";
import type { Venue } from "../sports/prediction-markets.ts";
import type { FeeSummary, StakeCost } from "./types.ts";

/** Kalshi rounds a fee UP to its decimals; Polymarket rounds to nearest. */
type AggregatorFeeParams = FeeParams & { rounding?: string };

interface ScheduleDoc {
  versions: Record<string, unknown>[];
}

/** The same mapping as Task 016's `fileVersions`, over an imported file. */
function versionsOf(doc: ScheduleDoc): FeeVersion[] {
  return doc.versions
    .map(
      (v) =>
        ({
          ...v,
          validFrom: Date.parse(String(v["validFrom"])),
          retrievedAt: Date.parse(String(v["retrievedAt"])),
          review: "reviewed",
        }) as FeeVersion,
    )
    .sort((a, b) => a.validFrom - b.validFrom);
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
  const maker =
    params.takerOnly || params.makerRate === 0
      ? "resting (maker) orders pay nothing"
      : `resting (maker) orders pay the same formula at ${pct(params.makerRate)}`;
  const verification = (v as unknown as { verification?: unknown }).verification;
  return {
    available: true,
    venue,
    version: v.version,
    params,
    summary: {
      rule: `Taker fee = contracts × ${pct(params.takerRate)} × price × (1 − price), ${rounding}; ${maker}.`,
      sources: v.sources.map((s) => s.url),
      scheduleVersion: v.version,
      caveat: typeof verification === "string" ? verification : null,
    },
  };
}

/** A taker's fee in USD for `contracts` at `price` under a venue's parameters. */
export function takerFeeUsd(params: AggregatorFeeParams, contracts: number, price: number): number {
  if (!(contracts > 0) || !(price > 0) || !(price < 1)) return 0;
  if (params.rounding !== "up") return fillFee(params, contracts, price, "taker");
  const k = 10 ** params.roundDecimals;
  const raw = contracts * params.takerRate * price * (1 - price);
  // The epsilon keeps a fee that is already a whole cent from being lifted
  // a cent by floating point (7 × 0.25 = 1.7500000000000002).
  return Math.ceil(raw * k - 1e-9) / k;
}

const r2 = (x: number): number => Math.round(x * 100) / 100;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const r5 = (x: number): number => Math.round(x * 100_000) / 100_000;

/**
 * What a stake buys on an order-book venue at one price, fee on top.
 * Kalshi sells whole contracts; Polymarket fractions (kept to 2 decimals).
 * @param price the price per contract the order is worked at, 0 to 1
 */
export function orderBookStakeCost(input: {
  venue: Venue;
  stakeUsd: number;
  price: number | null;
  priceBasis: "ask" | "quoted price";
  params: AggregatorFeeParams;
}): StakeCost {
  const { venue, stakeUsd, price, priceBasis, params } = input;
  if (price === null || !(price > 0) || !(price < 1)) {
    return { available: false, reason: "no usable price was returned for this side" };
  }
  const whole = venue === "kalshi";
  const contracts = whole
    ? Math.floor(stakeUsd / price)
    : Math.floor((stakeUsd / price) * 100) / 100;
  if (!(contracts > 0)) {
    return { available: false, reason: "the stake is smaller than one contract at this price" };
  }
  const notionalUsd = r5(contracts * price);
  const feeUsd = takerFeeUsd(params, contracts, price);
  const totalUsd = r5(notionalUsd + feeUsd);
  return {
    available: true,
    stakeUsd,
    contracts,
    priceUsed: r4(price),
    priceBasis,
    notionalUsd: r2(notionalUsd),
    feeUsd,
    totalUsd: r2(totalUsd),
    effectivePrice: r4(totalUsd / contracts),
    note: whole
      ? "Whole contracts only, so the total can be under the stake; the fee is added on top."
      : "The fee is added on top of the stake's contracts.",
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
    note: `Mantua's pool quote for this exact stake, price impact included; the fee (rate ${pct(q.ratePips / 1_000_000)} now) is inside the stake.`,
  };
}

/** Mantua's fee rule (D-105): the rate bounds are the contract's, mirrored in market-fee.ts. */
export const MANTUA_FEE_SUMMARY: FeeSummary = {
  rule: `Pool fee = contracts × rate × price × (1 − price); the rate moves between ${pct(MIN_RATE_PIPS / 1_000_000)} and ${pct(MAX_RATE_PIPS / 1_000_000)} with the pool's conditions and is quoted before every trade.`,
  sources: ["Mantua's pool contract (the same quote the trade ticket shows)"],
  scheduleVersion: null,
  caveat: null,
};
