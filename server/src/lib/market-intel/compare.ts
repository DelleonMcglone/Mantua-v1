/**
 * MKT-03 — one comparison of what a size would cost (or fetch) on each
 * venue's book, for contracts MKT-02 has judged against one anchor
 * contract. Pure: every input is passed in, nothing is read or stored.
 *
 * Each row is labelled `executable` (a book walked for the size) or
 * `reference` (a price that cannot be taken: a consensus, a last trade, a
 * model number). Reference rows are shown beside the books and never
 * ranked with them.
 *
 * An executable row's numbers come from the modules that own them:
 *  - fills, average and worst price: Task 012's `walkBook`;
 *  - spread and mid: `topOfBook`; depth within 2¢ of mid: `depthWithin`;
 *  - fees: Task 016's schedule in force at as_of (`scheduleAt`,
 *    `paramsFor`) and its `orderFee` on the walk's fills, plus the
 *    schedule's per-trade costs. No rate or rounding rule lives here.
 *  - slippage is the average fill against the best price on the side taken.
 *
 * A row is ranked only when it is `ok`: its contract is equivalent to the
 * anchor, the book was confirmed within the venue's staleness threshold,
 * the whole size fills, and every fee is known from a reviewed schedule.
 * Restricted, non-equivalent, ambiguous, missing, stale, partial and
 * fee-incomplete rows come back labelled with their reasons and are never
 * ranked. A lowest (buy) or highest (sell) net price is named only when
 * the comparison is complete: exactly one anchor row, at least two rows,
 * and EVERY executable row `ok`. One restricted, stale, missing, partial,
 * non-equivalent, ambiguous or fee-incomplete row means no venue is named
 * (review MI-4), and then `ranked` is empty too. What is named describes the books at as_of for this size
 * and nothing more.
 *
 * Inputs are not trusted to be well formed (review MI-3, MI-6, MI-8,
 * MI-12): a fee parameter that is not a finite number ≥ 0, a book that is
 * crossed, unsorted or holds a level without a usable price and size, a
 * timestamp no Date can hold and a staleness threshold above
 * `MAX_STALE_MS` each leave the row without a net price or without a
 * price at all. None of them throws: a fee schedule that cannot be read
 * is `fees_unavailable`, and a row whose data cannot be read at all is
 * `missing` with a fixed reason while the other rows are still compared.
 * Only the comparison's own size and as_of are refused with an error.
 */

import { feeParamsProblem, orderFee } from "../costs/fees.ts";
import { paramsFor, scheduleAt, type FeeVersion, type OtherCost } from "../costs/schedule.ts";
import { topOfBook } from "../venue-data/book.ts";
import { depthWithin } from "../venue-data/cross-venue.ts";
import { walkBook, type TakeSide } from "../venue-data/executable.ts";
import type { OrderBook } from "../venue-data/model.ts";
import { roundP } from "../venue-data/units.ts";
import type { ContractEquivalence } from "./equivalence.ts";
import { isTimeMs } from "./terms.ts";

/** Depth band: 2¢ either side of mid, as the Task 012 cross-venue view uses. */
export const DEPTH_BAND = 0.02;

/**
 * The longest a book may go unconfirmed and still be read, whatever
 * threshold the caller passes: a threshold above this is cut to it.
 */
export const MAX_STALE_MS = 300_000;

/** The smallest order size compared, and the step sizes come in (contracts). */
export const MIN_SIZE_CONTRACTS = 0.01;
export const SIZE_STEP_CONTRACTS = 0.01;

/** Fees are kept to five decimals, as Task 016 keeps them. */
const usd = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

export const ROW_STATUSES = [
  "restricted",
  "not_equivalent",
  "ambiguous",
  "missing",
  "stale",
  "partial",
  "fees_unavailable",
  "fees_unconfirmed",
  "ok",
] as const;
export type RowStatus = (typeof ROW_STATUSES)[number];

export interface BookQuoteInput {
  kind: "book";
  venue: string;
  contractId: string;
  /** The book at as_of, or null when there is none. */
  book: OrderBook | null;
  /** The venue's own timestamp of the book, unix ms. */
  venueTs: number | null;
  /** When the book was last received or confirmed, unix ms: age is measured from here. */
  receivedAt: number | null;
  /** The venue's staleness threshold, ms. */
  staleMs: number;
  /** Staleness the feed itself reported (heartbeat missing, book flagged), if any. */
  feedStaleReasons?: readonly string[];
  /** `anchor` for the anchor contract; otherwise MKT-02's verdict against the anchor. */
  equivalence: ContractEquivalence | "anchor" | null;
  /** Every known fee schedule version of the venue (Task 016). */
  feeVersions: readonly FeeVersion[];
  /** The contract's fee schedule reference (Task 013 `feeScheduleRef`). */
  feeType: string | null;
  /** Set when the venue's data may not be used: the book is not read at all. */
  restricted?: { reason: string } | null;
  /**
   * Set when the contract is not the one asked for (another game, another
   * outcome): the book is not read, the row is `ambiguous` and no venue is named.
   */
  unmatched?: { reasons: readonly string[] } | null;
}

export interface ReferenceInput {
  kind: "reference";
  /** Where the price comes from, in words ("sportsbook consensus", "last trade on polymarket"). */
  source: string;
  /**
   * The data-source registry id the price comes from: what the rights
   * check is run on. Null or empty: no price and no time are shown.
   */
  sourceId: string | null;
  price: number | null;
  /** When the price was true, unix ms. */
  at: number | null;
  /** Older than this at as_of, the price is not shown, ms; no limit when left out. */
  maxAgeMs?: number;
  /** Set when the source's data may not be used: no price and no time are shown. */
  restricted?: { reason: string } | null;
}

export interface ComparisonInput {
  side: TakeSide;
  sizeContracts: number;
  asOf: number;
  /** The contract every verdict was made against. */
  anchorContractId: string;
  quotes: readonly (BookQuoteInput | ReferenceInput)[];
}

export interface ExecutableQuote {
  requestedContracts: number;
  filledContracts: number;
  unfilledContracts: number;
  /** Contracts on the side walked. */
  availableContracts: number;
  partial: boolean;
  bestPrice: number;
  averageFillPrice: number;
  worstPrice: number;
  mid: number | null;
  spread: number | null;
  /** Average fill against the best price, signed as a cost (≥ 0). */
  slippageVsTop: number;
  /** Dollars on both sides within 2¢ of mid; null without a mid. */
  depth2cUsd: number | null;
  /** Dollars paid (buy) or received (sell) before fees. */
  notionalUsd: number;
  /** Venue fee on the fills; null when it cannot be computed. */
  feesUsd: number | null;
  /** The schedule's per-trade costs; null when one is not known. */
  otherCostsUsd: number | null;
  /** Buy: notional + fees + other. Sell: notional − fees − other. Null without fees. */
  netUsd: number | null;
  netPricePerContract: number | null;
  feeSchedule: { version: number; review: FeeVersion["review"]; feeType: string } | null;
}

export interface ExecutableRow {
  label: "executable";
  venue: string;
  contractId: string;
  status: RowStatus;
  /** Every reason the row is not `ok`, most serious first. Empty when `ok`. */
  reasons: string[];
  /** True only for `ok`: the row may be ranked. */
  rankable: boolean;
  equivalence: "anchor" | ContractEquivalence["verdict"] | "no_verdict";
  venueTs: number | null;
  receivedAt: number | null;
  /** as_of − receivedAt, ms. */
  ageMs: number | null;
  /** What a reader must be told about the match (the USD and USDC note); shown with the row. */
  notes: string[];
  /** Null for a restricted, missing or stale row: no price is shown from those. */
  quote: ExecutableQuote | null;
}

export interface ReferenceRow {
  label: "reference";
  /** The caller's words for the source; a fixed text when the row is restricted. */
  source: string;
  sourceId: string | null;
  /** `restricted`: the source may not be used here. `missing`: no usable price. */
  status: "ok" | "restricted" | "missing";
  reasons: string[];
  /** Null unless the row is `ok`. */
  price: number | null;
  at: number | null;
  ageMs: number | null;
  note: string;
}

export interface VenueComparison {
  side: TakeSide;
  sizeContracts: number;
  asOf: number;
  anchorContractId: string;
  rows: (ExecutableRow | ReferenceRow)[];
  comparison: {
    status: "comparable" | "not_comparable";
    /** Why nothing is named, when nothing is. */
    reason: string | null;
    /** Buy: the lowest net price per contract. Sell: the highest. */
    best: { venue: string; contractId: string; netPricePerContract: number } | null;
    /** The rows compared, best first. Empty when no best price is named. */
    ranked: { venue: string; contractId: string; netPricePerContract: number }[];
    /** Net price difference between the best and the next row, per contract. */
    differenceToNext: number | null;
    /** False when any executable row was left out of the ranking; nothing is named then. */
    complete: boolean;
    excluded: { venue: string; contractId: string; status: RowStatus; reasons: string[] }[];
    note: string;
    /** Every row's notes, once each: to be shown wherever the comparison is. */
    notes: string[];
  };
}

export const REFERENCE_NOTE =
  "reference price: not a quote that can be taken at any size; shown for context, never ranked";
export const COMPARISON_NOTE =
  "Net prices are for this size on the books as they stood at as_of, fees included. Books move; a later order may fill at other prices or not at all.";

type Collected = Partial<Record<RowStatus, string[]>>;
const add = (c: Collected, s: RowStatus, reason: string): void => {
  (c[s] ??= []).push(reason);
};

function equivalenceOf(
  q: BookQuoteInput,
  anchor: string,
  anchorRows: number,
  c: Collected,
): ExecutableRow["equivalence"] {
  const e = q.equivalence;
  if (e === "anchor") {
    if (q.contractId !== anchor) {
      add(c, "ambiguous", "marked as the anchor but is not the anchor contract");
      return "no_verdict";
    }
    if (anchorRows !== 1) {
      add(c, "ambiguous", "more than one row is marked as the anchor contract");
      return "no_verdict";
    }
    return "anchor";
  }
  const ids = e === null ? [] : [e.a, e.b];
  const mine = ids.some((r) => r.contractId === q.contractId && r.venue === q.venue);
  const theirs = ids.some((r) => r.contractId === anchor);
  if (e === null || !mine || !theirs || q.contractId === anchor) {
    add(c, "ambiguous", "no equivalence verdict for this contract against the anchor");
    return "no_verdict";
  }
  if (e.verdict === "not_equivalent") add(c, "not_equivalent", e.summary);
  if (e.verdict === "ambiguous") add(c, "ambiguous", e.summary);
  return e.verdict;
}

/** A dollar amount or a rate a fee can be computed from: a finite number, not negative. */
const amount = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;

/**
 * What makes a book unfit to walk (review MI-8): a level without a price
 * strictly between 0 and 1 or without a positive size, a side that is not
 * best first, or a bid at or above the ask.
 * @param book the book
 * @returns the reasons; empty for a book that can be walked
 */
export function bookProblems(book: OrderBook): string[] {
  const out: string[] = [];
  const sides: unknown[] = [book.bids, book.asks];
  if (!sides.every((s) => Array.isArray(s))) return ["the book's sides are not lists of levels"];
  const levelOk = (l: unknown): boolean => {
    const lv = l as { price?: { prob?: unknown }; sizeContracts?: unknown } | null;
    const p = lv?.price?.prob;
    const size = lv?.sizeContracts;
    return amount(p) && p > 0 && p < 1 && amount(size) && size > 0;
  };
  if (![...book.bids, ...book.asks].every(levelOk))
    return ["a level has no price strictly between 0 and 1, or no positive size"];
  const ordered = (levels: OrderBook["bids"], sign: 1 | -1): boolean =>
    levels.every((l, n) => {
      const before = levels.at(n - 1);
      return n === 0 || before === undefined || sign * (l.price.prob - before.price.prob) > 0;
    });
  if (!ordered(book.bids, -1)) out.push("bids are not best (highest) first, one level per price");
  if (!ordered(book.asks, 1)) out.push("asks are not best (lowest) first, one level per price");
  const bid = book.bids.at(0);
  const ask = book.asks.at(0);
  if (bid !== undefined && ask !== undefined && bid.price.prob >= ask.price.prob)
    out.push("the best bid is at or above the best ask");
  return out;
}

/** Fees for the fills; a schedule that cannot be read at all is `fees_unavailable`, never a throw. */
function fees(
  q: BookQuoteInput,
  asOf: number,
  fills: Parameters<typeof orderFee>[1],
  c: Collected,
): ReturnType<typeof feesOf> {
  // Reasons are collected apart and kept only when the schedule was read to the end.
  const own: Collected = {};
  try {
    const f = feesOf(q, asOf, fills, own);
    for (const k of ROW_STATUSES) for (const reason of own[k] ?? []) add(c, k, reason);
    return f;
  } catch {
    add(c, "fees_unavailable", "the fee schedule could not be read");
    return { feesUsd: null, otherCostsUsd: null, feeSchedule: null };
  }
}

function feesOf(
  q: BookQuoteInput,
  asOf: number,
  fills: Parameters<typeof orderFee>[1],
  c: Collected,
) {
  const v = scheduleAt(q.feeVersions, asOf);
  if (!v) {
    add(c, "fees_unavailable", "no fee schedule in force at as_of");
    return { feesUsd: null, otherCostsUsd: null, feeSchedule: null };
  }
  const feeSchedule = { version: v.version, review: v.review, feeType: q.feeType ?? "" };
  const fp = paramsFor(v, q.feeType);
  if (!fp.ok) {
    add(c, "fees_unavailable", fp.reason);
    return { feesUsd: null, otherCostsUsd: null, feeSchedule };
  }
  let feesUsd: number | null = null;
  const problem = feeParamsProblem(fp.params);
  if (problem !== null) add(c, "fees_unavailable", problem);
  else {
    const fee = orderFee(fp.params, fills, "taker");
    if (amount(fee)) feesUsd = fee;
    else add(c, "fees_unavailable", "the fee on the fills is not a usable amount");
  }
  const others: unknown = v.other;
  const listed = Array.isArray(others);
  if (!listed) add(c, "fees_unavailable", "the schedule's other costs are not listed");
  const perTrade = (listed ? (others as OtherCost[]) : []).filter((o) => o.scope === "per_trade");
  const usdOf = (o: OtherCost): unknown => o.usd;
  const notKnown = perTrade.filter((o) => usdOf(o) === null).map((o) => o.name);
  const notUsable = perTrade
    .filter((o) => usdOf(o) !== null && !amount(usdOf(o)))
    .map((o) => o.name);
  if (notKnown.length > 0)
    add(c, "fees_unavailable", `per-trade cost not known: ${notKnown.join(", ")}`);
  if (notUsable.length > 0)
    add(c, "fees_unavailable", `per-trade cost not a number or negative: ${notUsable.join(", ")}`);
  if (v.review !== "reviewed")
    add(
      c,
      "fees_unconfirmed",
      `fee schedule version ${String(v.version)} is ${v.review}, not reviewed`,
    );
  return {
    feesUsd,
    otherCostsUsd:
      !listed || notKnown.length > 0 || notUsable.length > 0
        ? null
        : usd(perTrade.reduce((a, o) => a + (o.usd ?? 0), 0)),
    feeSchedule,
  };
}

export const ROW_UNREADABLE = "the row's data could not be read";

/** One book's row; data that cannot be read marks this row, and the other rows are still compared. */
function executableRow(q: BookQuoteInput, i: ComparisonInput, anchorRows: number): ExecutableRow {
  try {
    return executableRowOf(q, i, anchorRows);
  } catch {
    const text = (x: unknown): string => (typeof x === "string" ? x : "");
    const raw = q as Partial<Record<"venue" | "contractId", unknown>> | null;
    return {
      label: "executable",
      venue: text(raw?.venue),
      contractId: text(raw?.contractId),
      status: "missing",
      reasons: [ROW_UNREADABLE],
      rankable: false,
      equivalence: "no_verdict",
      venueTs: null,
      receivedAt: null,
      ageMs: null,
      notes: [],
      quote: null,
    };
  }
}

function executableRowOf(q: BookQuoteInput, i: ComparisonInput, anchorRows: number): ExecutableRow {
  const c: Collected = {};
  const blank = {
    label: "executable" as const,
    venue: q.venue,
    contractId: q.contractId,
    rankable: false,
    notes: [],
  };
  if (q.restricted)
    return {
      ...blank,
      status: "restricted",
      reasons: [q.restricted.reason],
      equivalence: "no_verdict",
      venueTs: null,
      receivedAt: null,
      ageMs: null,
      quote: null,
    };
  if (q.unmatched)
    return {
      ...blank,
      status: "ambiguous",
      reasons:
        q.unmatched.reasons.length > 0
          ? [...q.unmatched.reasons]
          : ["the contract is not the one asked for"],
      equivalence: "no_verdict",
      venueTs: null,
      receivedAt: null,
      ageMs: null,
      quote: null,
    };
  const equivalence = equivalenceOf(q, i.anchorContractId, anchorRows, c);
  // A timestamp no Date can hold (another unit, say) is no timestamp.
  const venueTs = isTimeMs(q.venueTs) ? q.venueTs : null;
  const receivedAt = isTimeMs(q.receivedAt) ? q.receivedAt : null;
  const timed = venueTs !== null && receivedAt !== null;
  const ageMs = receivedAt === null ? null : i.asOf - receivedAt;
  // The caller's threshold, never above the cap; one that is not a number ≥ 0 makes the book stale.
  const staleMs = amount(q.staleMs) ? Math.min(q.staleMs, MAX_STALE_MS) : Number.NaN;
  const problems = q.book === null ? [] : bookProblems(q.book);
  if (q.book === null) add(c, "missing", "no book at as_of");
  else if (!timed) add(c, "missing", "book without a usable timestamp");
  if (problems.length > 0) add(c, "missing", `book not usable: ${problems.join("; ")}`);
  if (venueTs !== null && venueTs > i.asOf)
    add(c, "stale", "book timestamped by the venue after as_of: not usable at as_of");
  if (ageMs !== null && ageMs < 0)
    add(c, "stale", "book received after as_of: not usable at as_of");
  else if (ageMs !== null && !(ageMs <= staleMs))
    add(
      c,
      "stale",
      `book last confirmed ${String(ageMs)} ms before as_of (threshold ${String(staleMs)} ms)`,
    );
  for (const r of q.feedStaleReasons ?? []) add(c, "stale", `feed: ${r}`);

  let quote: ExecutableQuote | null = null;
  if (q.book !== null && timed && problems.length === 0 && c.stale === undefined) {
    const walk = walkBook(q.book, i.side, i.sizeContracts);
    const top = topOfBook(q.book);
    const best = i.side === "buy" ? top.bestAsk : top.bestBid;
    if (
      walk.averagePrice === null ||
      walk.worstPrice === null ||
      best === null ||
      !(walk.filledContracts > 0)
    )
      add(
        c,
        "missing",
        `nothing to ${i.side === "buy" ? "buy" : "sell into"} on this side of the book`,
      );
    else {
      if (!walk.complete)
        add(
          c,
          "partial",
          `only ${String(walk.filledContracts)} of ${String(i.sizeContracts)} contracts fill on the book`,
        );
      const f = fees(q, i.asOf, walk.fills, c);
      const sign = i.side === "buy" ? 1 : -1;
      const net =
        f.feesUsd === null || f.otherCostsUsd === null
          ? null
          : usd(walk.notionalUsd + sign * (f.feesUsd + f.otherCostsUsd));
      const perContract = net === null ? null : roundP(net / walk.filledContracts);
      // A net price that is not a positive finite number is no net price (review MI-3, MI-9).
      const priced = net !== null && perContract !== null && amount(perContract) && perContract > 0;
      if (net !== null && !priced)
        add(c, "fees_unavailable", "no usable net price for this size on this book");
      const netUsd = priced ? net : null;
      quote = {
        requestedContracts: walk.requestedContracts,
        filledContracts: walk.filledContracts,
        unfilledContracts: walk.unfilledContracts,
        availableContracts: walk.availableContracts,
        partial: !walk.complete,
        bestPrice: best,
        averageFillPrice: walk.averagePrice,
        worstPrice: walk.worstPrice,
        mid: top.mid,
        spread: top.spread,
        slippageVsTop: roundP(sign * (walk.averagePrice - best)),
        depth2cUsd: top.mid === null ? null : depthWithin(q.book, top.mid, DEPTH_BAND),
        notionalUsd: walk.notionalUsd,
        ...f,
        netUsd,
        netPricePerContract: priced ? perContract : null,
      };
    }
  }
  const status = ROW_STATUSES.find((s) => c[s] !== undefined) ?? "ok";
  return {
    ...blank,
    status,
    reasons: ROW_STATUSES.flatMap((s) => c[s] ?? []),
    rankable: status === "ok",
    notes: q.equivalence === "anchor" || q.equivalence === null ? [] : [...q.equivalence.notes],
    equivalence,
    venueTs,
    receivedAt,
    ageMs,
    quote,
  };
}

/** What a reference row says in place of the caller's words when it is restricted. */
export const REFERENCE_WITHHELD = "reference withheld";

function referenceRow(q: ReferenceInput, asOf: number): ReferenceRow {
  try {
    return referenceRowOf(q, asOf);
  } catch {
    return {
      label: "reference",
      source: REFERENCE_WITHHELD,
      sourceId: null,
      status: "restricted",
      reasons: [ROW_UNREADABLE],
      price: null,
      at: null,
      ageMs: null,
      note: REFERENCE_NOTE,
    };
  }
}

function referenceRowOf(q: ReferenceInput, asOf: number): ReferenceRow {
  const given: unknown = q.sourceId;
  const sourceId = typeof given === "string" && given.trim() !== "" ? given : null;
  const denied = q.restricted
    ? [q.restricted.reason]
    : sourceId === null
      ? ["the reference has no data-source registry id, so its rights cannot be checked"]
      : [];
  // Nothing of the reference is repeated for a restricted source, its id included.
  if (denied.length > 0)
    return {
      label: "reference",
      source: REFERENCE_WITHHELD,
      sourceId: null,
      status: "restricted",
      reasons: denied,
      price: null,
      at: null,
      ageMs: null,
      note: REFERENCE_NOTE,
    };
  const reasons: string[] = [];
  const price = amount(q.price) && q.price <= 1 ? q.price : null;
  if (price === null) reasons.push("no price, or not a probability between 0 and 1");
  const at = isTimeMs(q.at) && q.at <= asOf ? q.at : null;
  if (at === null) reasons.push("no time at or before as_of");
  else if (q.maxAgeMs !== undefined && !(amount(q.maxAgeMs) && asOf - at <= q.maxAgeMs))
    reasons.push(
      `price is from ${String(asOf - at)} ms before as_of (limit ${String(q.maxAgeMs)} ms)`,
    );
  const ok = reasons.length === 0;
  return {
    label: "reference",
    source: q.source,
    sourceId,
    status: ok ? "ok" : "missing",
    reasons,
    // a price without a time (or the reverse) is not shown: both or neither
    price: ok ? price : null,
    at: ok ? at : null,
    ageMs: ok && at !== null ? asOf - at : null,
    note: REFERENCE_NOTE,
  };
}

/**
 * @param size an order size in contracts
 * @returns whether it is at least the minimum and on the size step (review MI-9)
 */
export function sizeAllowed(size: number): boolean {
  if (!Number.isFinite(size) || size < MIN_SIZE_CONTRACTS) return false;
  const steps = size / SIZE_STEP_CONTRACTS;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/**
 * Compare venues for one side and size.
 * @param i the side, size (contracts, at least the minimum and on the step), as_of, the anchor contract and each venue's book or reference price
 * @returns one labelled row per input and the comparison across the rows that may be ranked
 */
export function compareVenues(i: ComparisonInput): VenueComparison {
  if (!(i.sizeContracts > 0) || !Number.isFinite(i.sizeContracts))
    throw new Error("compareVenues: size must be a positive number of contracts");
  if (!sizeAllowed(i.sizeContracts))
    throw new Error(
      `compareVenues: size must be at least ${String(MIN_SIZE_CONTRACTS)} contracts, in steps of ${String(SIZE_STEP_CONTRACTS)}`,
    );
  // A caller without types: any other word would be read as a sale.
  if (!["buy", "sell"].includes(i.side)) throw new Error("compareVenues: side must be buy or sell");
  if (!isTimeMs(i.asOf)) throw new Error("compareVenues: as_of must be a time");
  // Exactly one row may stand as the anchor (review MI-11).
  const isBook = (q: unknown): q is BookQuoteInput =>
    typeof q === "object" && q !== null && (q as { kind?: unknown }).kind === "book";
  const anchorRows = i.quotes.filter(
    (q) => isBook(q) && q.equivalence === "anchor" && q.contractId === i.anchorContractId,
  ).length;
  // Anything that is not a book is read as a reference, and one that cannot be read is withheld.
  const rows = i.quotes.map((q): ExecutableRow | ReferenceRow =>
    isBook(q) ? executableRow(q, i, anchorRows) : referenceRow(q, i.asOf),
  );
  const books = rows.filter((r): r is ExecutableRow => r.label === "executable");
  const sign = i.side === "buy" ? 1 : -1;
  const ranked = books
    .flatMap((r) =>
      r.rankable && amount(r.quote?.netPricePerContract)
        ? [
            {
              venue: r.venue,
              contractId: r.contractId,
              netPricePerContract: r.quote.netPricePerContract,
            },
          ]
        : [],
    )
    .sort((x, y) => sign * (x.netPricePerContract - y.netPricePerContract));
  const excluded = books
    .filter((r) => !r.rankable)
    .map((r) => ({
      venue: r.venue,
      contractId: r.contractId,
      status: r.status,
      reasons: r.reasons,
    }));
  const first = ranked.at(0);
  const second = ranked.at(1);
  const unranked = books.length - ranked.length;
  const reason = books.some((r) => r.status === "ambiguous")
    ? "a contract's equivalence is ambiguous: no venue is named"
    : anchorRows !== 1
      ? "the rows do not hold exactly one anchor contract: no venue is named"
      : first === undefined || second === undefined
        ? "fewer than two venues have a fresh, complete, fee-inclusive fill on an equivalent contract"
        : unranked > 0
          ? "not every venue has a fresh, complete, fee-inclusive fill on an equivalent contract: the comparison is incomplete and no venue is named"
          : first.netPricePerContract === second.netPricePerContract
            ? "the best net prices are equal"
            : null;
  return {
    side: i.side,
    sizeContracts: i.sizeContracts,
    asOf: i.asOf,
    anchorContractId: i.anchorContractId,
    rows,
    comparison: {
      status: reason === null ? "comparable" : "not_comparable",
      reason,
      best: reason === null ? (first ?? null) : null,
      // Rows in price order beside "nothing is named" would name one all the same.
      ranked: reason === null ? ranked : [],
      differenceToNext:
        reason === null && first !== undefined && second !== undefined
          ? roundP(Math.abs(first.netPricePerContract - second.netPricePerContract))
          : null,
      complete: unranked === 0,
      excluded,
      note: COMPARISON_NOTE,
      notes: [...new Set(books.flatMap((r) => r.notes))],
    },
  };
}
