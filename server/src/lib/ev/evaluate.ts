/**
 * Task 014 — `expected_value` for one contract, side and size at as_of,
 * from inputs already read at as_of (`expected-value.ts` reads them). Pure.
 * The probability is an approved signal or the consensus (`signal.ts`), the
 * payout probability always Task 013's, the price always the book walk at
 * the requested size, and every output says what it includes and excludes.
 */

import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import type { SpecRow } from "../contract-spec/spec-sync.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel, ContractStatus } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { BEFORE_COSTS, type CostModel } from "./costs.ts";
import { evAtFill } from "./formula.ts";
import { notEvaluable } from "./gates.ts";
import { evInterval, evLabel } from "./label.ts";
import { evLadder } from "./ladder.ts";
import { lockupAndCosts } from "./evaluate-extras.ts";

export type Probability =
  | { source: "consensus"; pHome: number; asOf: number; books: number }
  | {
      source: "signal";
      signal: string;
      version: string;
      pHome: number;
      interval: [number, number];
      evidence: boolean;
      asOf: number;
    };

export interface EvInputs {
  contractId: string;
  side: "yes" | "no";
  size: number;
  asOf: number;
  /** The spec of the contract bought (YES: this one; NO: the other outcome token). */
  spec: SpecRow | null;
  book: {
    bids: [string, string][];
    asks: [string, string][];
    receivedAt: number;
    venueTs: number;
    stale: boolean;
    staleReasons: string[];
  } | null;
  status: ContractStatus | null;
  game: { gameId: string; kickoffMs: number; seasonType: "REG" | "POST" };
  probability: Probability | null;
  costs: CostModel | null;
}

export const LADDER_SIZES = [1, 10, 100, 1000] as const;
const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/** @param i the inputs at as_of */
export function evaluate(i: EvInputs) {
  const head = { contractId: i.contractId, side: i.side, size: i.size, asOf: i.asOf };
  const why = notEvaluable(i);
  if (why !== null || !i.spec || !i.book || !i.probability)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: why ?? "missing input",
    };
  const pr = i.probability;
  const spec = i.spec.spec;
  const pay = (pHome: number) => payoutProbability(spec, outcomeProbs(pHome, i.game.seasonType));
  const [lo, hi] = pr.source === "signal" ? pr.interval : [pr.pHome, pr.pHome];
  const central = pay(pr.pHome);
  const ends = [pay(lo), pay(hi)];
  if (!central.supported || ends.some((e) => !e.supported))
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: central.supported ? "payout probability unsupported" : central.reason,
    };
  const ps = ends.map((e) => (e.supported ? e.expectedPayout : central.expectedPayout));
  const payout = {
    probability: central.expectedPayout,
    low: Math.min(...ps),
    high: Math.max(...ps),
    pVoid: central.pVoid,
    assumptions: central.assumptions,
  };
  const payIn = {
    payoutProbability: payout.probability,
    pVoid: payout.pVoid,
    voidRefund: payout.pVoid > 0 ? ("cost" as const) : null,
  };
  const book = makeBook(levels(i.book.bids), levels(i.book.asks));
  const main = evLadder(book, payIn, [i.size], payout.probability)[0];
  if (!main.ev || main.averagePrice === null)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: "no fill at as_of",
    };
  const iv = evInterval(
    { low: payout.low, central: payout.probability, high: payout.high },
    payIn,
    main.averagePrice,
  );
  const top = book.asks[0]?.price.prob ?? main.averagePrice;
  const extras = lockupAndCosts(i, book, main.ev);
  return {
    ...head,
    evaluable: true as const,
    label: evLabel(pr.source, iv, pr.source === "signal" && pr.evidence),
    probability: pr,
    payout,
    price: {
      averagePrice: main.averagePrice,
      worstPrice: main.worstPrice,
      filled: main.filled,
      unfilled: main.unfilled,
      complete: main.complete,
      topOfBook: top,
    },
    grossGap: r4(payout.probability - top),
    ev: {
      ...evAtFill(payIn, { averagePrice: main.averagePrice, filledContracts: main.filled }),
      interval: iv,
    },
    ladder: evLadder(book, payIn, LADDER_SIZES, payout.probability),
    ...extras,
    includes: [
      "payout probability under the contract's rules",
      "executable fill price for the requested size",
    ],
    excludes: i.costs ? [] : [BEFORE_COSTS],
    sources: {
      probability: pr.source === "signal" ? `${pr.signal}@${pr.version}` : "market consensus",
      probabilityAsOf: pr.asOf,
      specVersion: i.spec.version,
      bookReceivedAt: i.book.receivedAt,
    },
  };
}

export type EvResult = ReturnType<typeof evaluate>;
