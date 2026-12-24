/**
 * Task 014 — read the inputs of one expected-value evaluation at as_of:
 * the contract bought (YES: this one; NO: the other outcome token of its
 * market), its game, the spec in force (Task 013), the last stored book
 * and whether it is fresh (Task 012), the market status, and the
 * probability: an approved signal through its loader, or the consensus,
 * with the evidence Task 015's sources measure (the books' probabilities,
 * the venue's price history).
 */

import type { DB } from "../../db/client.ts";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { getSpec } from "../contract-spec/store.ts";
import { reliabilityFor, venueReliability } from "../liquidity/reliability-read.ts";
import { getConsensus } from "../odds/read.ts";
import { bookProbsAt, priceRiskAt } from "../uncertainty/read.ts";
import type { CostModel } from "./costs.ts";
import type { EvInputs, Probability } from "./evaluate.ts";
import { bookAt, contractBought, mappedGame } from "./ev-read-parts.ts";
import { notEvaluable } from "./gates.ts";
import { eligibleProbability, readEligibility } from "./signal.ts";

const spreadOf = (b: EvInputs["book"]): number | null => {
  const [bid, ask] = [b?.bids.at(0)?.[0], b?.asks.at(0)?.[0]];
  return bid === undefined || ask === undefined ? null : Number(ask) - Number(bid);
};

/** An approved signal's probability at as_of (evaluation scripts only: it reads Task 010 stores). */
export type SignalLoader = (
  signal: string,
  gameId: string,
  asOf: number,
) => Promise<Probability | null>;

/**
 * What an evaluation reads about this contract and its game alone: its spec,
 * book, status and probability at as_of, without the venue-wide measures.
 */
async function ownInputs(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  asOf: number,
  loadSignal?: SignalLoader,
) {
  const c = await contractBought(db, contractId, side);
  const game = await mappedGame(db, contractId);
  if (!c || !game) return null;
  const [spec, market] = await Promise.all([
    getSpec(db, c.bought, asOf),
    bookAt(db, c.venue, c.bought, asOf),
  ]);
  const fromSignal = await eligibleProbability(
    readEligibility(),
    game.gameId,
    game.kickoffMs,
    asOf,
    loadSignal,
  );
  const cons = fromSignal ? null : await getConsensus(db, game.gameId, new Date(asOf));
  const probabilityWith = (bookProbs: number[]): Probability | null =>
    fromSignal ??
    (cons
      ? {
          source: "consensus",
          pHome: Number(cons.homeProb),
          asOf: cons.asOf.getTime(),
          books: cons.bookCount,
          bookProbs,
        }
      : null);
  return { venue: c.venue, game, spec, market, cons, probabilityWith };
}

/**
 * Whether a YES contract could have a price at as_of, from its own rules, book
 * and probability. False means `evaluate` refuses it at every size, so nothing
 * venue-wide need be read; true does not promise that it is evaluable.
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param asOf unix ms
 */
export async function mayBePriced(db: DB, contractId: string, asOf: number): Promise<boolean> {
  // One read settles most: spreads, totals and contracts without complete rules
  const spec = await getSpec(db, contractId, asOf);
  if (!spec?.complete || spec.spec.identity.marketKind !== "moneyline") return false;
  const own = await ownInputs(db, contractId, "yes", asOf);
  const probability = own?.probabilityWith([]);
  if (!own || !probability) return false;
  const { game, market } = own;
  if (notEvaluable({ spec: own.spec, ...market, probability }) !== null || !own.spec) return false;
  return payoutProbability(own.spec.spec, outcomeProbs(probability.pHome, game.seasonType))
    .supported;
}

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes or no
 * @param size contracts
 * @param asOf unix ms
 * @param costs the next task's cost model, or null (before costs)
 * @param loadSignal an approved signal's loader, or none
 * @returns the inputs, or null when the contract or its game is unknown
 */
export async function readEvInputs(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  size: number,
  asOf: number,
  costs: CostModel | null,
  loadSignal?: SignalLoader,
): Promise<EvInputs | null> {
  const own = await ownInputs(db, contractId, side, asOf, loadSignal);
  if (!own) return null;
  const { venue, game, spec, market, cons } = own;
  const [bookProbs, priceRisk, venueRel] = await Promise.all([
    cons ? bookProbsAt(db, game.gameId, cons.asOf, cons.noVigMethod) : Promise.resolve([]),
    priceRiskAt(db, venue, asOf),
    venueReliability(db, venue, asOf),
  ]);
  const probability = own.probabilityWith(bookProbs);
  return {
    contractId,
    side,
    size,
    asOf,
    spec,
    ...market,
    game,
    probability,
    costs,
    priceRisk,
    // Task 017: the reliability measured on books of this book's own liquidity level
    reliability: reliabilityFor(venueRel, spreadOf(market.book)),
  };
}
