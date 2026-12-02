/**
 * Task 019 — applying a scenario's overrides to the pipeline's inputs.
 * The result is a new, hypothetical `EvInputs`; the originals are never
 * mutated and nothing is written anywhere. Only inputs change here: the
 * probability, the order book, and which fee schedule applies. Every
 * number downstream is then computed by the existing modules.
 *
 *  - Probability: set outright, shifted in log-odds (a signal's refit
 *    samples move with it), replaced by the market consensus, or moved to
 *    a low percentile of Task 015's payout distribution (found by
 *    bisection on Task 013's own payout function). Player statuses become
 *    a log-odds shift through the information model.
 *  - Book: every price moves by the shift (levels pushed outside (0, 1)
 *    drop out); sizes are multiplied; the spread is widened evenly.
 *  - Fees: the cost model is asked as of the next version's start.
 */

import type { FitFor } from "../sizing/exposure-fit.ts";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { evaluate, type EvInputs, type Probability } from "../ev/evaluate.ts";
import type { Overrides, Status } from "./schema.ts";

/** Translates a player's status into a shift of P(home), in log-odds, from an existing model. */
export interface InformationModel {
  id: string;
  /** @returns the shift, or null when the model has nothing for that team or player */
  shift(team: string, player: string | null, status: Status): number | null;
}

export interface ScenarioContext {
  /** The live inputs at as_of (Task 014's, with the cost model). */
  inputs: EvInputs;
  /** The market consensus at as_of, for "the market is right"; null when the inputs already use it or none exists. */
  consensus: Extract<Probability, { source: "consensus" }> | null;
  info: InformationModel | null;
  /** When the next announced fee schedule version starts; null when none is announced. */
  nextFeesAt: number | null;
  /** Task 024's pre-trade exposure check for sizing, when one is in use. */
  exposureFit?: FitFor;
}

type Rows = [string, string][];
const lg = (p: number): number => Math.log(p / (1 - p));
const sg = (z: number): number => 1 / (1 + Math.exp(-z));
const fmt = (x: number): string => String(Math.round(x * 1e6) / 1e6);

function withPHome(pr: Probability, pHome: number): Probability {
  if (pr.source === "consensus") return { ...pr, pHome };
  const d = lg(pHome) - lg(pr.pHome);
  return {
    ...pr,
    pHome,
    samples: pr.samples.map((s) => sg(lg(Math.min(Math.max(s, 1e-9), 1 - 1e-9)) + d)),
  };
}

/** P(home) at which the contract's payout probability equals `target` (Task 013's payout is monotone in it). */
function pHomeForPayout(i: EvInputs, target: number): number | null {
  const spec = i.spec?.spec;
  if (!spec) return null;
  const pay = (p: number) => {
    const r = payoutProbability(spec, outcomeProbs(p, i.game.seasonType));
    return r.supported ? r.expectedPayout : null;
  };
  const [a, b] = [pay(0.001), pay(0.999)];
  if (a === null || b === null) return null;
  const rising = b > a;
  let lo = 0.001;
  let hi = 0.999;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if ((pay(mid) ?? 0) < target === rising) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function bookWith(
  book: NonNullable<EvInputs["book"]>,
  o: Overrides,
): NonNullable<EvInputs["book"]> {
  const shift = (o.price_shift_cents ?? 0) / 100;
  const bid = Number(book.bids.at(0)?.[0] ?? NaN);
  const ask = Number(book.asks.at(0)?.[0] ?? NaN);
  const widen =
    o.spread_widen_to !== undefined && Number.isFinite(bid) && Number.isFinite(ask)
      ? Math.max(o.spread_widen_to - (ask - bid), 0) / 2
      : 0;
  const m = o.depth_multiplier ?? 1;
  const move = (rows: Rows, by: number): Rows =>
    rows
      .map(([p, s]): [string, string] => [fmt(Number(p) + by), fmt(Number(s) * m)])
      .filter(([p, s]) => Number(p) > 0 && Number(p) < 1 && Number(s) > 0);
  return { ...book, bids: move(book.bids, shift - widen), asks: move(book.asks, shift + widen) };
}

/**
 * @param ctx the live inputs and what the overrides may draw on
 * @param o validated overrides (`validateOverrides` returned no error)
 * @returns hypothetical inputs for the existing pipeline
 */
export function applyOverrides(ctx: ScenarioContext, o: Overrides): EvInputs {
  const i = ctx.inputs;
  let probability =
    o.probability_source === "consensus" && ctx.consensus ? ctx.consensus : i.probability;
  if (probability && o.payout_percentile !== undefined) {
    const base = evaluate({ ...i, probability });
    const u = base.evaluable ? base.payout.uncertainty.intervals : null;
    const p = u ? pHomeForPayout(i, o.payout_percentile === 10 ? u["80"][0] : u["50"][0]) : null;
    if (p !== null) probability = withPHome(probability, p);
  }
  if (probability && o.p_home_set !== undefined) probability = withPHome(probability, o.p_home_set);
  let shift = o.p_home_logit_shift ?? 0;
  for (const [team, status] of Object.entries(o.qb_status ?? {}))
    shift += ctx.info?.shift(team, null, status) ?? 0;
  for (const [key, status] of Object.entries(o.player_status ?? {})) {
    const cut = key.lastIndexOf(":");
    shift += ctx.info?.shift(key.slice(0, Math.max(cut, 0)), key.slice(cut + 1), status) ?? 0;
  }
  if (probability && shift !== 0)
    probability = withPHome(probability, sg(lg(probability.pHome) + shift));
  const touchesBook =
    o.price_shift_cents !== undefined ||
    o.depth_multiplier !== undefined ||
    o.spread_widen_to !== undefined;
  const costs = i.costs;
  const at = ctx.nextFeesAt;
  return {
    ...i,
    probability,
    book: i.book && touchesBook ? bookWith(i.book, o) : i.book,
    costs:
      costs && o.fee_schedule === "next" && at !== null
        ? {
            id: `${costs.id}+next-fees`,
            estimate: (r) => costs.estimate({ ...r, asOf: Math.max(r.asOf, at) }),
          }
        : costs,
  };
}
