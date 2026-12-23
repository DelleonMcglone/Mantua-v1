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
 * ranked. A lowest (buy) or highest (sell) net price is named only when at
 * least two rows are `ok` and no row is ambiguous; it describes the books
 * at as_of for this size and nothing more.
 */

import { orderFee } from "../costs/fees.ts";
import { paramsFor, scheduleAt, type FeeVersion } from "../costs/schedule.ts";
import { topOfBook } from "../venue-data/book.ts";
import { depthWithin } from "../venue-data/cross-venue.ts";
import { walkBook, type TakeSide } from "../venue-data/executable.ts";
import type { OrderBook } from "../venue-data/model.ts";
import { roundP } from "../venue-data/units.ts";
import type { ContractEquivalence } from "./equivalence.ts";

/** Depth band: 2¢ either side of mid, as the Task 012 cross-venue view uses. */
export const DEPTH_BAND = 0.02;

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
}

export interface ReferenceInput {
  kind: "reference";
  /** Where the price comes from ("sportsbook consensus", "last trade on polymarket"). */
  source: string;
  price: number | null;
  /** When the price was true, unix ms. */
  at: number | null;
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
  /** Null for a restricted, missing or stale row: no price is shown from those. */
  quote: ExecutableQuote | null;
}

export interface ReferenceRow {
  label: "reference";
  source: string;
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
    /** The `ok` rows, best first. */
    ranked: { venue: string; contractId: string; netPricePerContract: number }[];
    /** Net price difference between the best and the next row, per contract. */
    differenceToNext: number | null;
    /** False when any executable row was left out of the ranking. */
    complete: boolean;
    excluded: { venue: string; contractId: string; status: RowStatus; reasons: string[] }[];
    note: string;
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
  c: Collected,
): ExecutableRow["equivalence"] {
  const e = q.equivalence;
  if (e === "anchor") {
    if (q.contractId === anchor) return "anchor";
    add(c, "ambiguous", "marked as the anchor but is not the anchor contract");
    return "no_verdict";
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

function fees(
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
  const rounding = (fp.params as { rounding?: unknown }).rounding;
  let feesUsd: number | null = null;
  if (rounding !== undefined)
    add(
      c,
      "fees_unavailable",
      `the schedule rounds fees ${JSON.stringify(rounding)}, a rule the costs module's order fee does not apply`,
    );
  else feesUsd = orderFee(fp.params, fills, "taker");
  const perTrade = v.other.filter((o) => o.scope === "per_trade");
  const notKnown = perTrade.filter((o) => o.usd === null).map((o) => o.name);
  if (notKnown.length > 0)
    add(c, "fees_unavailable", `per-trade cost not known: ${notKnown.join(", ")}`);
  if (v.review !== "reviewed")
    add(
      c,
      "fees_unconfirmed",
      `fee schedule version ${String(v.version)} is ${v.review}, not reviewed`,
    );
  return {
    feesUsd,
    otherCostsUsd: notKnown.length > 0 ? null : usd(perTrade.reduce((a, o) => a + (o.usd ?? 0), 0)),
    feeSchedule,
  };
}

function executableRow(q: BookQuoteInput, i: ComparisonInput): ExecutableRow {
  const c: Collected = {};
  const blank = {
    label: "executable" as const,
    venue: q.venue,
    contractId: q.contractId,
    rankable: false,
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
  const equivalence = equivalenceOf(q, i.anchorContractId, c);
  const timed = q.venueTs !== null && q.receivedAt !== null;
  const ageMs = q.receivedAt === null ? null : i.asOf - q.receivedAt;
  if (q.book === null) add(c, "missing", "no book at as_of");
  else if (!timed) add(c, "missing", "book without a timestamp");
  if (ageMs !== null && ageMs < 0)
    add(c, "stale", "book received after as_of: not usable at as_of");
  else if (ageMs !== null && !(ageMs <= q.staleMs))
    add(
      c,
      "stale",
      `book last confirmed ${String(ageMs)} ms before as_of (threshold ${String(q.staleMs)} ms)`,
    );
  for (const r of q.feedStaleReasons ?? []) add(c, "stale", `feed: ${r}`);

  let quote: ExecutableQuote | null = null;
  if (q.book !== null && timed && c.stale === undefined) {
    const walk = walkBook(q.book, i.side, i.sizeContracts);
    const top = topOfBook(q.book);
    const best = i.side === "buy" ? top.bestAsk : top.bestBid;
    if (walk.averagePrice === null || walk.worstPrice === null || best === null)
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
      const netUsd =
        f.feesUsd === null || f.otherCostsUsd === null
          ? null
          : usd(walk.notionalUsd + sign * (f.feesUsd + f.otherCostsUsd));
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
        netPricePerContract: netUsd === null ? null : roundP(netUsd / walk.filledContracts),
      };
    }
  }
  const status = ROW_STATUSES.find((s) => c[s] !== undefined) ?? "ok";
  return {
    ...blank,
    status,
    reasons: ROW_STATUSES.flatMap((s) => c[s] ?? []),
    rankable: status === "ok",
    equivalence,
    venueTs: q.venueTs,
    receivedAt: q.receivedAt,
    ageMs,
    quote,
  };
}

/**
 * Compare venues for one side and size.
 * @param i the side, size (contracts, > 0), as_of, the anchor contract and each venue's book or reference price
 * @returns one labelled row per input and the comparison across the rows that may be ranked
 */
export function compareVenues(i: ComparisonInput): VenueComparison {
  if (!(i.sizeContracts > 0) || !Number.isFinite(i.sizeContracts))
    throw new Error("compareVenues: size must be a positive number of contracts");
  if (!Number.isFinite(i.asOf)) throw new Error("compareVenues: as_of must be a time");
  const rows = i.quotes.map((q): ExecutableRow | ReferenceRow =>
    q.kind === "book"
      ? executableRow(q, i)
      : {
          label: "reference",
          source: q.source,
          price: q.price,
          at: q.at,
          ageMs: q.at === null ? null : i.asOf - q.at,
          note: REFERENCE_NOTE,
        },
  );
  const books = rows.filter((r): r is ExecutableRow => r.label === "executable");
  const sign = i.side === "buy" ? 1 : -1;
  const ranked = books
    .flatMap((r) =>
      r.rankable && r.quote?.netPricePerContract != null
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
  const reason = books.some((r) => r.status === "ambiguous")
    ? "a contract's equivalence is ambiguous: no venue is named"
    : first === undefined || second === undefined
      ? "fewer than two venues have a fresh, complete, fee-inclusive fill on an equivalent contract"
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
      ranked,
      differenceToNext:
        reason === null && first !== undefined && second !== undefined
          ? roundP(Math.abs(first.netPricePerContract - second.netPricePerContract))
          : null,
      complete: excluded.length === 0,
      excluded,
      note: COMPARISON_NOTE,
    },
  };
}
