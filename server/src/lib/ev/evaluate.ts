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
import { bucketOf, type PriceRisk } from "../uncertainty/price.ts";
import { evUncertainty } from "../uncertainty/ev-uncertainty.ts";
import type { SourceName } from "../uncertainty/types.ts";
import { liquidityLabel, type Reliability } from "../liquidity/label.ts";
import { bookProfile } from "../liquidity/profile.ts";
import { evLabel, type EvInterval } from "./label.ts";
import { evLadder } from "./ladder.ts";
import { lockupOf } from "./evaluate-extras.ts";
import { netEv } from "./net.ts";

export type Probability =
  | {
      source: "consensus";
      pHome: number;
      asOf: number;
      books: number;
      /** The contributing books' no-vig P(home) at the consensus's as_of (Task 015 estimation). */
      bookProbs: number[];
    }
  | {
      source: "signal";
      signal: string;
      version: string;
      pHome: number;
      /** P(home) under each Task 008 weight refit (Task 015 estimation). */
      samples: number[];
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
  /** Measured best-ask movement by liquidity bucket before as_of (Task 015), or null without history. */
  priceRisk: PriceRisk | null;
  /** Task 015 sources switched off (the label-change report and the reruns only). */
  disabled?: ReadonlySet<SourceName>;
  /** Task 017: the venue's measured depth reliability (unmeasured when absent). */
  reliability?: Reliability;
  /** Simulation draws (Task 017's capacity search uses fewer); default Task 015's. */
  draws?: number;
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
  const central = pay(pr.pHome);
  if (!central.supported)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: central.reason,
    };
  const payIn = {
    payoutProbability: central.expectedPayout,
    pVoid: central.pVoid,
    voidRefund: central.pVoid > 0 ? ("cost" as const) : null,
  };
  const book = makeBook(levels(i.book.bids), levels(i.book.asks));
  const minOrder = spec.trading.minOrderSize;
  const liquidity = liquidityLabel(
    bookProfile(book),
    { stale: false, reasons: [] },
    minOrder.status === "known" ? minOrder.value : 1,
    i.reliability ?? { fragileShare: null, refillShare: null },
  );
  if (liquidity.label === "not tradeable")
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: `not tradeable: ${liquidity.reasons.join(", ")}`,
    };
  const main = evLadder(book, payIn, [i.size], central.expectedPayout)[0];
  if (!main.ev || main.averagePrice === null)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: "no fill at as_of",
    };
  const bid = book.bids.at(0)?.price.prob;
  const ask = book.asks.at(0)?.price.prob;
  const bucket = bucketOf(bid === undefined || ask === undefined ? null : ask - bid);
  const risk = i.priceRisk ? { ...i.priceRisk[bucket], bucket } : null;
  const fee = spec.trading.feeScheduleRef;
  const cost = i.costs
    ? i.costs.estimate({
        venue: spec.identity.venue,
        contractId: i.contractId,
        side: "buy",
        size: i.size,
        asOf: i.asOf,
        book,
        feeType: fee.status === "known" ? fee.value : null,
        priceRisk: risk,
      })
    : null;
  if (cost && !cost.available)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: `costs: ${cost.reason}`,
    };
  const u = evUncertainty({
    spec,
    seasonType: i.game.seasonType,
    pHome: pr.pHome,
    averagePrice: main.averagePrice,
    probability: {
      ...(pr.source === "consensus"
        ? { kind: "consensus" as const, books: pr.bookProbs }
        : { kind: "signal" as const, samples: pr.samples }),
      ageHours: Math.max(i.asOf - pr.asOf, 0) / 3_600_000,
    },
    price: {
      risk,
      filled: main.filled,
      size: i.size,
    },
    ...(cost ? { costPerContract: cost.subtractPerContract } : {}),
    ...(i.disabled ? { disabled: i.disabled } : {}),
    ...(i.draws ? { draws: i.draws } : {}),
  });
  if (!u)
    return {
      ...head,
      evaluable: false as const,
      label: "not evaluable" as const,
      reason: "payout probability unsupported",
    };
  const payout = {
    probability: central.expectedPayout,
    low: u.payout.intervals["95"][0],
    high: u.payout.intervals["95"][1],
    pVoid: central.pVoid,
    assumptions: central.assumptions,
    uncertainty: u.payout,
  };
  const breakEven = r4(main.averagePrice);
  const iv: EvInterval = {
    low: u.ev.intervals["95"][0],
    central: u.ev.central,
    high: u.ev.intervals["95"][1],
    breakEven,
    lowMinusBreakEven: r4(payout.low - breakEven),
    uncertainty: u.ev,
  };
  const top = book.asks[0]?.price.prob ?? main.averagePrice;
  const net = cost && u.net ? netEv(cost, main.ev, u.net, payout) : null;
  return {
    ...head,
    evaluable: true as const,
    // with costs, the label is on net EV
    label: evLabel(pr.source, net ? net.interval : iv, pr.source === "signal" && pr.evidence),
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
    ...lockupOf(i, main.ev),
    liquidity,
    costs: cost ? { model: i.costs?.id ?? "", ...cost } : null,
    netEv: net,
    includes: [
      "payout probability under the contract's rules",
      "executable fill price for the requested size",
      ...(cost ? cost.includes : []),
    ],
    excludes: cost ? cost.excludes : [BEFORE_COSTS],
    sources: {
      probability: pr.source === "signal" ? `${pr.signal}@${pr.version}` : "market consensus",
      probabilityAsOf: pr.asOf,
      specVersion: i.spec.version,
      bookReceivedAt: i.book.receivedAt,
    },
  };
}

export type EvResult = ReturnType<typeof evaluate>;
