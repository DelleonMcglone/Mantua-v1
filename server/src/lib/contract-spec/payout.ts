/**
 * Task 013 — `payoutProbability`: what a contract is worth under its own
 * rules, given a forecaster's game-outcome probabilities. Every later
 * comparison of a Mantua probability with a venue price uses this, never
 * the raw win probability. Pure.
 *
 *  - Winner contracts: E = P(team wins) + P(tie) × tie payout. A tie that
 *    voids is excluded and E is conditional on no void, with P(void) given.
 *  - Overtime excluded: regulation probabilities, from the forecaster or
 *    from the historical regulation-tie rate (stated in `assumptions`).
 *  - A forecaster without a tie probability gets the documented historical
 *    rate (`outcomeProbs`), and the output says so.
 *  - No result (postponed past the deadline, cancelled, abandoned): the
 *    rules' payout is reported; its probability is not estimated.
 *  - Spread and total contracts are refused: no forecaster provides a
 *    margin or total-points distribution.
 */

import type { ContractSpec, Payout } from "./model.ts";
import { REGULATION_TIE_RATE, TIE_RATE } from "./rates.ts";

export { TIE_RATE } from "./rates.ts";

export interface OutcomeProbs {
  homeWin: number;
  awayWin: number;
  tie: number;
  tieSource: "forecaster" | "historical";
  /** The regulation-tie rate to use (Task 015 draws it); default the historical rate. */
  regulationTie?: number;
}

export type PayoutResult =
  | { supported: false; reason: string }
  | {
      supported: true;
      expectedPayout: number;
      pFull: number;
      pHalf: number;
      pZero: number;
      pVoid: number;
      noResult: { payout: Payout | null; probability: null; note: string };
      assumptions: string[];
    };

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * Outcome probabilities from a two-way probability (P(home) given a decided game), with the documented tie rate.
 * @param pHomeGivenDecided e.g. the no-vig sportsbook consensus
 * @param seasonType REG or POST
 */
export function outcomeProbs(pHomeGivenDecided: number, seasonType: "REG" | "POST"): OutcomeProbs {
  const t = seasonType === "POST" ? TIE_RATE.postseason.rate : TIE_RATE.regularSeason.rate;
  return {
    homeWin: (1 - t) * pHomeGivenDecided,
    awayWin: (1 - t) * (1 - pHomeGivenDecided),
    tie: t,
    tieSource: "historical",
  };
}

/**
 * @param spec the contract's spec in force
 * @param p the forecaster's outcome probabilities
 */
export function payoutProbability(spec: ContractSpec, p: OutcomeProbs): PayoutResult {
  const x = payoutExact(spec, p);
  if (!x.supported) return x;
  return {
    ...x,
    expectedPayout: r4(x.expectedPayout),
    pFull: r4(x.pFull),
    pHalf: r4(x.pHalf),
    pZero: r4(x.pZero),
    pVoid: r4(x.pVoid),
  };
}

/**
 * `payoutProbability` before rounding: for a simulation that lays a
 * game's outcomes on one line, where rounded shares of two contracts on
 * the same game would overlap (Task 029 fix F4-1).
 * @param spec the contract's spec in force
 * @param p the forecaster's outcome probabilities
 */
export function payoutExact(spec: ContractSpec, p: OutcomeProbs): PayoutResult {
  const o = spec.identity.outcome;
  if (spec.identity.marketKind !== "moneyline" || o?.kind !== "winner")
    return {
      supported: false,
      reason: "no forecaster provides a margin or total-points distribution",
    };
  const { tie, postponement } = spec.edge;
  const ot = spec.event.overtimeIncluded;
  if (ot.status !== "known")
    return { supported: false, reason: "unknown payout rule: event.overtimeIncluded" };
  if (tie.status !== "known") return { supported: false, reason: "unknown payout rule: edge.tie" };
  const home = o.teamKey === spec.identity.homeTeamKey;
  if (!home && o.teamKey !== spec.identity.awayTeamKey)
    return { supported: false, reason: "the outcome team is not in this game" };
  const mine = home ? p.homeWin : p.awayWin;
  const assumptions =
    p.tieSource === "historical"
      ? [
          `tie probability ${String(r4(p.tie))} is the historical rate (${TIE_RATE.regularSeason.seasons}, ${TIE_RATE.regularSeason.source}), not the forecaster's`,
        ]
      : [];
  let win = mine;
  let tieP = p.tie;
  if (!ot.value) {
    const reg = p.regulationTie ?? REGULATION_TIE_RATE.rate;
    if (reg < p.tie)
      return {
        supported: false,
        reason: "tie probability above the historical regulation-tie rate",
      };
    win = mine - ((reg - p.tie) * mine) / (p.homeWin + p.awayWin);
    tieP = reg;
    assumptions.push(
      `overtime excluded: ${String(r4(reg))} of games tied after regulation (${REGULATION_TIE_RATE.seasons}), overtime wins split by the forecaster's odds`,
    );
  }
  const t = tie.value;
  const voidP = t.kind === "void" ? tieP : 0;
  const tieYes = t.kind === "pays" ? t.yes : 0;
  const lose = 1 - win - tieP;
  const e = (win + tieP * tieYes) / (1 - voidP);
  return {
    supported: true,
    expectedPayout: e,
    pFull: win + (tieYes === 1 ? tieP : 0),
    pHalf: tieYes > 0 && tieYes < 1 ? tieP : 0,
    pZero: lose + (t.kind === "pays" && tieYes === 0 ? tieP : 0),
    pVoid: voidP,
    noResult: {
      payout: postponement.status === "known" ? postponement.value.ifNotPlayed : null,
      probability: null,
      note: "not estimated: the schedule data omits cancelled games",
    },
    assumptions,
  };
}
