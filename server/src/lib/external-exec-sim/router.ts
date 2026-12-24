/**
 * EXEC-04 — the size-aware order router. The same inputs under the same
 * committed risk policy give the same decision, and every decision carries
 * the trail of reasons that led to it. The policy and settings files are the
 * only thing read.
 *
 * What it compares, per venue, for the size asked:
 *  - executable price: the book levels the order would actually take;
 *  - fees: the costs module's fee on each level taken;
 *  - depth and slippage: how much is there within the price limit and
 *    within the allowed distance from the best price;
 *  - settlement: how long the venue takes to make a fill final;
 *  - capital: the cash (buy) or position (sell) free at that venue.
 *
 * What it refuses:
 *  - a user whose eligibility is not explicitly true (unknown is a refusal;
 *    the router does not decide eligibility, it only reads the flag);
 *  - a venue that is not on the allowlist passed in, or not a simulation;
 *  - a venue whose contract is not the one asked for or equivalent to it
 *    (`order-gate.ts`): ambiguous and unknown are refused too. Size goes
 *    only to venues that passed, whatever else was refused;
 *  - two venues that offer one listing: the same depth would be counted twice;
 *  - an order that does not pass the exposure check, or one the check
 *    cannot be computed for. The whole order is refused, not trimmed. A buy is
 *    checked at the most its legs can cost at their limits, not at the cost
 *    the plan expects;
 *  - a decision time ahead of the router's own clock, or behind it by more
 *    than a quote may be old: a time given a day ahead would read today's
 *    spending as yesterday's;
 *  - a quote that, by the router's own clock, has expired or is older than
 *    allowed, one from after the decision time, or one with no fee rules;
 *  - a request or a quote whose times are not finite numbers, and a venue
 *    whose free cash or position is negative: an invalid input is a
 *    no-trade or an unused venue with its reason, never an exception.
 *
 * The request is copied once, before anything is checked, and only the copy
 * is used (`plain-copy.ts`).
 *
 * No atomicity across venues: each leg is an independent order. A plan
 * with more than one leg is taken only when it fills more or costs less
 * than the best single venue, and every leg states what is held and what
 * is left unfilled if it is the only leg that fills.
 *
 * A decision is for the snapshot it was given: two decisions from one
 * snapshot can each pass the exposure check and together break a limit. The
 * account and the contract terms are the caller's statement (`order-gate.ts`).
 *
 * SIMULATION ONLY: a decision is a plan for simulated venues.
 */

import { feeParamsProblem } from "../costs/fees.ts";
import type { FeeParams } from "../costs/schedule.ts";
import type { ContractTerms } from "../market-intel/terms.ts";
import { VENUE_IDS } from "../venue-data/model.ts";
import { contractAnswer, exposureAnswer, listingOf, type RouterExposure } from "./order-gate.ts";
import { plainCopy } from "./plain-copy.ts";
import { isLogTime } from "./order-log.ts";
import type { Clock, Level, Micro, Side, VenueQuote } from "./types.ts";
import { feeMicro, MAX_QTY, minBig, notionalMicro, PRICE_SCALE, worstBuyMicro } from "./units.ts";

export interface RouterVenueInput {
  readonly quote: VenueQuote;
  /** The terms of the contract the venue quotes; null (not known) is refused. */
  readonly terms: ContractTerms | null;
  /** Cash free at the venue (not reserved by open orders). */
  readonly freeCashMicro: Micro;
  /** Contracts of this contract free to sell at the venue. */
  readonly freePositionContracts: bigint;
}

export interface RouteRequest {
  /** `eligible` must be exactly true; undefined or null means unknown, which is refused. */
  readonly user: { readonly id: string; readonly eligible?: boolean | null | undefined };
  /** The venues this decision may use. A venue not listed is refused. */
  readonly venueAllowlist: readonly string[];
  readonly contractId: string;
  /** The terms of the contract asked for. Every venue's contract is compared with them. */
  readonly asked: ContractTerms;
  /** The account the order would join; null (not known) is refused. */
  readonly exposure: RouterExposure | null;
  readonly side: Side;
  readonly qty: bigint;
  /** Never pay more (buy) or accept less (sell) than this on any level. */
  readonly limitPriceMicro: Micro;
  /** The decision time. Checked against the router's own clock. */
  readonly now: number;
  readonly venues: readonly RouterVenueInput[];
  /** A quote older than this is refused even before its own expiry. */
  readonly maxQuoteAgeMs: number;
  /** Levels further than this from the best eligible price are not taken. Null: only the limit applies. */
  readonly maxSlippageMicro: Micro | null;
  /** A venue slower than this to settle is not used. Null: no bound. */
  readonly maxSettlementMs: number | null;
  /** Whether a plan for less than `qty` is acceptable. */
  readonly allowPartial: boolean;
  /** With `allowPartial`: the least quantity worth routing. */
  readonly minFillQty: bigint;
  /** A multi-venue plan must beat the best single venue by more than this to be taken on cost alone. */
  readonly minSplitBenefitMicro: Micro;
}

export interface Reason {
  readonly stage:
    | "request"
    | "eligibility"
    | "venue"
    | "contract"
    | "quote"
    | "levels"
    | "compare"
    | "exposure"
    | "decision";
  readonly venueId: string | null;
  readonly code: string;
  readonly detail: string;
}

export interface RouteLeg {
  readonly venueId: string;
  /** The venue's own contract: the one asked for, or one equivalent to it. */
  readonly contractId: string;
  readonly side: Side;
  readonly qty: bigint;
  /** The worst level this leg takes: the tightest limit that still fills the plan. */
  readonly limitPriceMicro: Micro;
  readonly tif: "IOC";
  readonly takes: readonly Level[];
  readonly expectedNotionalMicro: Micro;
  readonly expectedFeeMicro: Micro;
  /** The leg must not be submitted at or after this time (its quote's expiry). */
  readonly validUntil: number;
  readonly settlementMs: number;
  /** The position if this leg fills as planned and no other leg fills at all. */
  readonly ifOnlyThisLegFills: {
    readonly filledQty: bigint;
    readonly unfilledQty: bigint;
    /** Cash out (buy, with fees) or in (sell, after fees). */
    readonly cashMicro: Micro;
  };
}

export type NoTradeCode =
  | "invalid_request"
  | "user_not_eligible"
  | "eligibility_unknown"
  | "no_usable_venue"
  | "no_liquidity_within_limits"
  | "insufficient_capital"
  | "below_minimum_fill"
  | "exposure_limit"
  | "exposure_unknown";

export type RouteDecision =
  | {
      readonly kind: "route";
      readonly mode: "simulation";
      readonly inputDigest: string;
      readonly legs: readonly RouteLeg[];
      readonly requestedQty: bigint;
      readonly routedQty: bigint;
      /** Left out of the plan: not routed anywhere, not resting anywhere. */
      readonly unroutedQty: bigint;
      readonly expectedNotionalMicro: Micro;
      readonly expectedFeeMicro: Micro;
      /** Buy: notional + fees. Sell: notional − fees. */
      readonly expectedAllInMicro: Micro;
      /** Legs are independent orders; nothing makes them fill together. */
      readonly atomic: false;
      readonly validUntil: number;
      readonly reasons: readonly Reason[];
    }
  | {
      readonly kind: "no_trade";
      readonly mode: "simulation";
      readonly inputDigest: string;
      readonly code: NoTradeCode;
      readonly reasons: readonly Reason[];
    };

interface Usable {
  readonly venueId: string;
  readonly listing: { readonly venue: string; readonly contractId: string };
  readonly params: FeeParams;
  readonly levels: readonly Level[];
  readonly validUntil: number;
  readonly settlementMs: number;
  readonly freeCashMicro: Micro;
  readonly freePositionContracts: bigint;
}

interface Slice {
  readonly v: Usable;
  readonly level: Level;
  /** All-in value of a reference lot at this level, for ranking only. */
  readonly rank: bigint;
}

interface Plan {
  readonly legs: RouteLeg[];
  readonly qty: bigint;
  readonly notional: Micro;
  readonly fee: Micro;
  readonly allIn: Micro;
  readonly capitalBound: boolean;
}

const REF_LOT = 1000n;

/** A stable text form of any input value: keys sorted, bigints marked. */
export function canonical(x: unknown): string {
  if (typeof x === "bigint") return `${String(x)}n`;
  if (x === undefined) return "undefined";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(canonical).join(",")}]`;
  if (x instanceof Map)
    return `map${canonical([...(x as Map<unknown, unknown>)].map((e) => canonical(e)).sort())}`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

/** FNV-1a (64-bit) of a string, as 16 hex digits. An identifier, not a security measure. */
export function digest(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

const cmp = (a: bigint, b: bigint): number => (a === b ? 0 : a < b ? -1 : 1);
const str = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

/** The most contracts (≤ want) a budget buys at one price, fee included. */
function affordable(p: FeeParams, priceMicro: Micro, want: bigint, budget: Micro): bigint {
  const cost = (q: bigint): Micro =>
    notionalMicro(priceMicro, q) + feeMicro(p, q, priceMicro, "taker");
  if (cost(want) <= budget) return want;
  let lo = 0n;
  let hi = want;
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (cost(mid) <= budget) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

/** Fill the size from the given venues' levels, best all-in level first. */
function plan(r: RouteRequest, venues: readonly Usable[]): Plan {
  const slices: Slice[] = venues.flatMap((v) =>
    v.levels.map((level) => {
      const gross = notionalMicro(level.priceMicro, REF_LOT);
      const fee = feeMicro(v.params, REF_LOT, level.priceMicro, "taker");
      return { v, level, rank: r.side === "buy" ? gross + fee : -(gross - fee) };
    }),
  );
  slices.sort(
    (a, b) =>
      cmp(a.rank, b.rank) ||
      a.v.settlementMs - b.v.settlementMs ||
      str(a.v.venueId, b.v.venueId) ||
      cmp(a.level.priceMicro, b.level.priceMicro),
  );
  const cash = new Map(venues.map((v) => [v.venueId, v.freeCashMicro]));
  const pos = new Map(venues.map((v) => [v.venueId, v.freePositionContracts]));
  const takes = new Map<string, Level[]>();
  let rem = r.qty;
  let capitalBound = false;
  for (const s of slices) {
    if (rem === 0n) break;
    const want = minBig(rem, s.level.qty);
    let take: bigint;
    if (r.side === "buy") {
      const budget = cash.get(s.v.venueId) ?? 0n;
      take = affordable(s.v.params, s.level.priceMicro, want, budget);
      const spent =
        notionalMicro(s.level.priceMicro, take) +
        feeMicro(s.v.params, take, s.level.priceMicro, "taker");
      cash.set(s.v.venueId, budget - spent);
    } else {
      const free = pos.get(s.v.venueId) ?? 0n;
      take = minBig(want, free);
      pos.set(s.v.venueId, free - take);
    }
    if (take < want) capitalBound = true;
    if (take === 0n) continue;
    takes.set(s.v.venueId, [
      ...(takes.get(s.v.venueId) ?? []),
      { priceMicro: s.level.priceMicro, qty: take },
    ]);
    rem -= take;
  }
  const routed = r.qty - rem;
  const legs: RouteLeg[] = venues
    .filter((v) => takes.has(v.venueId))
    .map((v) => {
      const ts = takes.get(v.venueId) ?? [];
      const qty = ts.reduce((a, t) => a + t.qty, 0n);
      const notional = ts.reduce((a, t) => a + notionalMicro(t.priceMicro, t.qty), 0n);
      const fee = ts.reduce((a, t) => a + feeMicro(v.params, t.qty, t.priceMicro, "taker"), 0n);
      const worst = ts.reduce(
        (a, t) =>
          r.side === "buy" ? (t.priceMicro > a ? t.priceMicro : a) : minBig(a, t.priceMicro),
        r.side === "buy" ? 0n : PRICE_SCALE,
      );
      return {
        venueId: v.venueId,
        contractId: v.listing.contractId,
        side: r.side,
        qty,
        limitPriceMicro: worst,
        tif: "IOC" as const,
        takes: ts,
        expectedNotionalMicro: notional,
        expectedFeeMicro: fee,
        validUntil: v.validUntil,
        settlementMs: v.settlementMs,
        ifOnlyThisLegFills: {
          filledQty: qty,
          unfilledQty: r.qty - qty,
          cashMicro: r.side === "buy" ? notional + fee : notional - fee,
        },
      };
    });
  const notional = legs.reduce((a, l) => a + l.expectedNotionalMicro, 0n);
  const fee = legs.reduce((a, l) => a + l.expectedFeeMicro, 0n);
  return {
    legs,
    qty: routed,
    notional,
    fee,
    allIn: r.side === "buy" ? notional + fee : notional - fee,
    capitalBound,
  };
}

/** True when plan a is strictly better than plan b for the side, at equal quantity. */
const cheaper = (side: Side, a: Plan, b: Plan, by: Micro): boolean =>
  side === "buy" ? b.allIn - a.allIn > by : a.allIn - b.allIn > by;

/**
 * Decide where, how much and at what limit — or not to trade.
 * @param r the order, the user's eligibility flag, the allowlist, the quotes and the capital
 * @param clock the router's own clock, read once
 * @returns a routed plan with independent legs, or an explicit no-trade, each with its reasons
 */
export function route(r: RouteRequest, clock: Clock): RouteDecision {
  // An input this function cannot evaluate is a no-trade, never an exception.
  try {
    return decide(plainCopy(r), clock.now());
  } catch (e) {
    const detail = `the request could not be evaluated: ${e instanceof Error ? e.message : String(e)}`;
    return {
      kind: "no_trade",
      mode: "simulation",
      inputDigest: "0".repeat(16),
      code: "invalid_request",
      reasons: [{ stage: "decision", venueId: null, code: "invalid_request", detail }],
    };
  }
}

/** Whether fee parameters give a usable fee: a reference lot at this price costs a whole, non-negative amount. */
function feesUsable(p: FeeParams, levels: readonly Level[]): boolean {
  try {
    // A schedule the costs module's fee does not apply (a round-up rule) has no usable fee here.
    if (feeParamsProblem(p) !== null) return false;
    return [...levels.map((l) => l.priceMicro), PRICE_SCALE / 2n].every(
      (price) => feeMicro(p, REF_LOT, price, "taker") >= 0n,
    );
  } catch {
    return false;
  }
}

function decide(r: RouteRequest, clockNow: unknown): RouteDecision {
  const inputDigest = digest(canonical(r));
  const reasons: Reason[] = [];
  const say = (stage: Reason["stage"], venueId: string | null, code: string, detail: string) =>
    reasons.push({ stage, venueId, code, detail });
  const none = (code: NoTradeCode, detail: string): RouteDecision => {
    say("decision", null, code, detail);
    return { kind: "no_trade", mode: "simulation", inputDigest, code, reasons };
  };

  const eligible: unknown = r.user.eligible;
  if (eligible === undefined || eligible === null)
    return none("eligibility_unknown", "the user's eligibility was not given; unknown is refused");
  // Exactly true, not merely truthy: the text "false" or a 1 is not an eligible user.
  if (eligible !== true) return none("user_not_eligible", "the user is not marked eligible");
  say("eligibility", null, "eligible", "the user is marked eligible by the caller");
  const whole = (x: unknown): x is bigint => typeof x === "bigint";
  const side: unknown = r.side;
  if (
    !whole(r.qty) ||
    !whole(r.limitPriceMicro) ||
    !whole(r.minFillQty) ||
    !whole(r.minSplitBenefitMicro) ||
    (r.maxSlippageMicro !== null && !whole(r.maxSlippageMicro)) ||
    (side !== "buy" && side !== "sell") ||
    r.qty <= 0n ||
    r.qty > MAX_QTY ||
    r.limitPriceMicro <= 0n ||
    r.limitPriceMicro >= PRICE_SCALE ||
    r.minFillQty < 0n ||
    r.minSplitBenefitMicro < 0n ||
    (r.maxSlippageMicro !== null && r.maxSlippageMicro < 0n)
  )
    return none("invalid_request", "quantity, price limit or bounds out of range");
  // A time that is not a finite number passes every comparison: without this, an expired quote would never expire.
  if (
    !Number.isFinite(r.now) ||
    !Number.isFinite(r.maxQuoteAgeMs) ||
    r.maxQuoteAgeMs < 0 ||
    (r.maxSettlementMs !== null && !(Number.isFinite(r.maxSettlementMs) && r.maxSettlementMs >= 0))
  )
    return none("invalid_request", "the decision time or a time bound is not a finite number");
  if (!isLogTime(clockNow) || r.now > clockNow || clockNow - r.now > r.maxQuoteAgeMs)
    return none("invalid_request", "the decision time is not the time on the router's clock");
  // Exactly true or false: a text such as "false" would allow a partial plan.
  if (typeof (r.allowPartial as unknown) !== "boolean")
    return none("invalid_request", "whether a partial plan is allowed is not true or false");
  say(
    "request",
    null,
    "accepted",
    `${r.side} ${String(r.qty)} of ${r.contractId}, limit ${String(r.limitPriceMicro)} micro`,
  );

  const asked = listingOf(r.asked);
  if (asked?.contractId !== r.contractId)
    return none("invalid_request", "the terms given are not those of the contract asked for");
  const askedText = canonical(r.asked);
  /** Every contract found to be the one asked for or equivalent to it, routed to or not. */
  const listings = [asked];
  let refusedContract = false;

  const allow = new Set(r.venueAllowlist);
  const seen = new Set<string>();
  /** Venues whose contract passed, by listing: one listing offered twice is the same book twice. */
  const offers = new Map<string, number>();
  const passed: { v: RouterVenueInput; listing: { venue: string; contractId: string } }[] = [];
  const usable: Usable[] = [];
  const given: unknown = r.venues;
  if (!Array.isArray(given)) return none("invalid_request", "the venues are not a list");
  const inputs: RouterVenueInput[] = [];
  for (const x of given as unknown[]) {
    const q: unknown =
      typeof x === "object" && x !== null ? (x as { quote?: unknown }).quote : null;
    const ok =
      typeof q === "object" &&
      q !== null &&
      typeof (q as { venueId?: unknown }).venueId === "string" &&
      Array.isArray((q as { bids?: unknown }).bids) &&
      Array.isArray((q as { asks?: unknown }).asks);
    if (ok) inputs.push(x as RouterVenueInput);
    else
      say("venue", null, "invalid_input", "a venue input has no quote, venue id or book; ignored");
  }
  inputs.sort((a, b) => str(a.quote.venueId, b.quote.venueId));
  for (const v of inputs) {
    const q = v.quote;
    const id = q.venueId;
    const mode: string = q.mode;
    if (seen.has(id)) {
      say("venue", id, "duplicate_input", "a second quote for the venue was ignored");
      continue;
    }
    seen.add(id);
    if (!allow.has(id)) say("venue", id, "not_on_allowlist", "the venue is not on the allowlist");
    else if (mode !== "simulation")
      say("venue", id, "not_simulation", "only simulated venues can be routed to");
    if (!allow.has(id) || mode !== "simulation") continue;
    // The contract first: nothing about a venue's price matters if it is another bet.
    const answer = contractAnswer(r.asked, v.terms, canonical(v.terms) === askedText);
    say("contract", id, answer.code, answer.detail);
    const listing = listingOf(v.terms);
    if (!answer.ok || listing === null) {
      refusedContract = true;
      continue;
    }
    // A quote under a real venue's name must be for that venue's contract. Simulated ids say nothing.
    if ((VENUE_IDS as readonly string[]).includes(id) && id !== listing.venue) {
      say("contract", id, "terms_of_another_venue", `the terms are of a ${listing.venue} contract`);
      refusedContract = true;
      continue;
    }
    listings.push(listing);
    passed.push({ v, listing });
    offers.set(canonical(listing), (offers.get(canonical(listing)) ?? 0) + 1);
  }
  for (const { v, listing } of passed) {
    const q = v.quote;
    const id = q.venueId;
    if ((offers.get(canonical(listing)) ?? 0) > 1) {
      say(
        "contract",
        id,
        "duplicate_listing",
        `another venue id offers the same ${listing.venue} contract; neither is used`,
      );
      refusedContract = true;
    } else if (q.contractId !== listing.contractId)
      say("quote", id, "wrong_contract", `the quote is for ${q.contractId}`);
    else if (
      !Number.isFinite(q.quotedAt) ||
      !Number.isFinite(q.expiresAt) ||
      !Number.isFinite(q.settlementMs) ||
      q.settlementMs < 0
    )
      say("quote", id, "quote_times_invalid", "a time on the quote is not a finite number");
    // By the clock, not the decision time: a quote can expire between the two.
    else if (q.expiresAt <= clockNow)
      say("quote", id, "quote_expired", `expired at ${String(q.expiresAt)}`);
    else if (q.quotedAt > r.now)
      say("quote", id, "quote_from_future", "quoted after the decision time");
    else if (clockNow - q.quotedAt > r.maxQuoteAgeMs)
      say("quote", id, "quote_stale", `${String(clockNow - q.quotedAt)} ms old`);
    else if (q.feeParams === null) say("quote", id, "no_fee_rules", "no fee rules on record");
    else if (r.maxSettlementMs !== null && q.settlementMs > r.maxSettlementMs)
      say("venue", id, "settlement_too_slow", `${String(q.settlementMs)} ms to settle`);
    else if (
      typeof v.freeCashMicro !== "bigint" ||
      typeof v.freePositionContracts !== "bigint" ||
      v.freeCashMicro < 0n ||
      v.freePositionContracts < 0n
    )
      say("venue", id, "invalid_capital", "free cash or free position is negative or not a number");
    else {
      const side = r.side === "buy" ? q.asks : q.bids;
      // Only real levels count: a level with no quantity, or a price off the grid, is not liquidity.
      const levels = side.filter(
        (l: Level | null) =>
          typeof l === "object" &&
          l !== null &&
          typeof l.qty === "bigint" &&
          typeof l.priceMicro === "bigint" &&
          l.qty > 0n &&
          l.qty <= MAX_QTY &&
          l.priceMicro > 0n &&
          l.priceMicro < PRICE_SCALE,
      );
      if (levels.length < side.length)
        say(
          "levels",
          id,
          "empty_or_invalid_levels_ignored",
          `${String(side.length - levels.length)} level(s) with no quantity or an invalid price were ignored`,
        );
      if (!feesUsable(q.feeParams, levels)) {
        say("quote", id, "fee_rules_invalid", "the fee rules do not give a usable fee");
        continue;
      }
      usable.push({
        venueId: id,
        listing,
        params: q.feeParams,
        levels,
        validUntil: q.expiresAt,
        settlementMs: q.settlementMs,
        freeCashMicro: v.freeCashMicro,
        freePositionContracts: v.freePositionContracts,
      });
      say("venue", id, "usable", "allowlisted, quote current, fee rules on record");
    }
  }
  if (refusedContract && usable.length > 0)
    say(
      "contract",
      null,
      "refused_venues_not_replaced",
      "size is planned only on venues whose contract passed; none is moved to a refused one",
    );
  if (usable.length === 0)
    return none("no_usable_venue", "no venue passed the venue and quote checks");

  const within = (l: Level): boolean =>
    r.side === "buy" ? l.priceMicro <= r.limitPriceMicro : l.priceMicro >= r.limitPriceMicro;
  const tops = usable.flatMap((v) => v.levels.filter(within).map((l) => l.priceMicro));
  const best = tops.reduce<Micro | null>(
    (a, p) => (a === null || (r.side === "buy" ? p < a : p > a) ? p : a),
    null,
  );
  const near = (l: Level): boolean =>
    r.maxSlippageMicro === null ||
    best === null ||
    (r.side === "buy" ? l.priceMicro - best : best - l.priceMicro) <= r.maxSlippageMicro;
  const bounded = usable.map((v) => {
    const levels = v.levels.filter((l) => l.qty > 0n && within(l) && near(l));
    const depth = levels.reduce((a, l) => a + l.qty, 0n);
    say(
      "levels",
      v.venueId,
      depth > 0n ? "depth_within_limits" : "no_depth_within_limits",
      `${String(depth)} contracts within the price limit and slippage bound`,
    );
    return { ...v, levels };
  });
  if (bounded.every((v) => v.levels.length === 0))
    return none(
      "no_liquidity_within_limits",
      "no level is inside the price limit and slippage bound",
    );

  const combined = plan(r, bounded);
  const singles = bounded
    .map((v) => ({ v, p: plan(r, [v]) }))
    .sort(
      (a, b) =>
        cmp(b.p.qty, a.p.qty) ||
        (r.side === "buy" ? cmp(a.p.allIn, b.p.allIn) : cmp(b.p.allIn, a.p.allIn)) ||
        a.v.settlementMs - b.v.settlementMs ||
        str(a.v.venueId, b.v.venueId),
    );
  const single = singles.at(0)?.p ?? combined;
  let chosen = single;
  if (combined.legs.length > 1) {
    if (combined.qty > single.qty) {
      chosen = combined;
      say(
        "compare",
        null,
        "split_fills_more",
        `several venues fill ${String(combined.qty)}; the best single venue fills ${String(single.qty)}`,
      );
    } else if (cheaper(r.side, combined, single, r.minSplitBenefitMicro)) {
      chosen = combined;
      say(
        "compare",
        null,
        "split_is_cheaper",
        `several venues: ${String(combined.allIn)} micro all-in; best single venue: ${String(single.allIn)}`,
      );
    } else
      say(
        "compare",
        null,
        "single_venue_preferred",
        "splitting does not beat one venue by more than the required benefit; legs are not atomic",
      );
  } else say("compare", null, "single_venue", "one venue serves the plan");

  if (chosen.qty === 0n)
    return none(
      "insufficient_capital",
      "free cash or position covers no contract at any usable venue",
    );
  if (chosen.qty < r.qty) {
    const why = chosen.capitalBound ? "capital" : "depth";
    if (!r.allowPartial)
      return none(
        chosen.capitalBound ? "insufficient_capital" : "no_liquidity_within_limits",
        `only ${String(chosen.qty)} of ${String(r.qty)} can be routed (${why}); partial plans are not allowed`,
      );
    if (chosen.qty < r.minFillQty)
      return none(
        "below_minimum_fill",
        `only ${String(chosen.qty)} can be routed (${why}); the minimum is ${String(r.minFillQty)}`,
      );
    say(
      "decision",
      null,
      "partial_plan",
      `${String(chosen.qty)} of ${String(r.qty)} routed (${why}); ${String(r.qty - chosen.qty)} is left unrouted, not resting anywhere`,
    );
  }
  const worstOf = (l: RouteLeg): Micro => {
    const v = usable.find((x) => x.venueId === l.venueId);
    if (!v) throw new Error("a leg has no venue");
    return worstBuyMicro(v.params, l.qty, l.limitPriceMicro);
  };
  const fit = exposureAnswer(
    {
      side: r.side,
      asked: r.asked,
      legs: chosen.legs.map((l) => ({
        listing: usable.find((v) => v.venueId === l.venueId)?.listing ?? asked,
        qty: l.qty,
        worstMicro: r.side === "buy" ? worstOf(l) : 0n,
      })),
      listings,
    },
    r.exposure,
    // The clock, so an old decision time cannot choose an older policy version, day or week.
    clockNow,
  );
  if (!fit.ok) {
    say("exposure", null, fit.code, fit.detail);
    return none(
      fit.code === "exposure_limit" ? "exposure_limit" : "exposure_unknown",
      "the order was refused by the exposure check; nothing is routed",
    );
  }
  say("exposure", null, fit.code, fit.detail);
  for (const l of chosen.legs)
    say(
      "decision",
      l.venueId,
      "leg",
      `${String(l.qty)} at limit ${String(l.limitPriceMicro)}; if only this leg fills: ${String(l.ifOnlyThisLegFills.filledQty)} held, ${String(l.ifOnlyThisLegFills.unfilledQty)} unfilled`,
    );
  if (chosen.legs.length > 1)
    say(
      "decision",
      null,
      "not_atomic",
      "legs are independent orders; any subset may fill, and each leg states its own exposure",
    );
  return {
    kind: "route",
    mode: "simulation",
    inputDigest,
    legs: chosen.legs,
    requestedQty: r.qty,
    routedQty: chosen.qty,
    unroutedQty: r.qty - chosen.qty,
    expectedNotionalMicro: chosen.notional,
    expectedFeeMicro: chosen.fee,
    expectedAllInMicro: chosen.allIn,
    atomic: false,
    validUntil: chosen.legs.reduce((a, l) => Math.min(a, l.validUntil), Number.POSITIVE_INFINITY),
    reasons,
  };
}
