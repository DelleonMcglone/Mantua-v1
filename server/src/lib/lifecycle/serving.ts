/**
 * Task 010 — what the serving path shows for one side of one game. While
 * the slot's production model is the deployed estimator, its probability;
 * on the kill switch, a demotion, or no approved production model, the
 * market consensus, with a statement saying so. A production model
 * computed by the batch job (serving-forecast.ts) is served from its
 * stored current forecast, and falls back to the market consensus, saying
 * why, whenever it has none for the game. Any other production entry is
 * never served — market consensus instead. No shadow model's output is
 * ever an input here: a stored forecast is passed in only for the model
 * the lifecycle log names as production. Pure.
 */

import { STORE_SERVED, type StoredForecast } from "./serving-forecast.ts";
import { PRODUCTION_ESTIMATOR, type Serving } from "./slot-read.ts";

export interface Served {
  /** Probability for the side in bps; null when market consensus is served and there is no market price. */
  bps: number | null;
  source: "model" | "market consensus";
  model: string | null;
  version: string | null;
  statement: string;
}

const CONSENSUS =
  "No approved production model is active for NFL win probability: this is the market consensus.";

/**
 * @param serving the slot's serving answer
 * @param estimatorBps the deployed estimator's probability for the side
 * @param marketBps the market's probability for the side, if any
 * @param stored for a store-served production model: its current forecast
 *   for this game (home side), or why it has none; omitted otherwise
 * @param side the side the probability is for
 */
export function serve(
  serving: Serving,
  estimatorBps: number,
  marketBps: number | null,
  stored: StoredForecast | null = null,
  side: "home" | "away" = "home",
): Served {
  if (typeof serving === "object" && serving.model === PRODUCTION_ESTIMATOR)
    return {
      bps: estimatorBps,
      source: "model",
      model: serving.model,
      version: serving.version,
      statement: `Mantua's production model (${serving.model}) for NFL win probability.`,
    };
  if (typeof serving === "object" && STORE_SERVED.has(serving.model)) {
    if (stored !== null && stored.homeBps !== null)
      return {
        bps: side === "home" ? stored.homeBps : 10_000 - stored.homeBps,
        source: "model",
        model: serving.model,
        version: serving.version,
        statement: `Mantua's model (${serving.model}) for NFL win probability.`,
      };
    return {
      bps: marketBps,
      source: "market consensus",
      model: null,
      version: null,
      statement: `Mantua's model (${serving.model}) is not shown for this game because ${
        stored?.reason ?? "its forecast could not be read"
      }: this is the market consensus.`,
    };
  }
  const why =
    typeof serving === "object"
      ? `The registered production model ${serving.model} has no serving implementation: this is the market consensus.`
      : CONSENSUS;
  return { bps: marketBps, source: "market consensus", model: null, version: null, statement: why };
}

/**
 * Task 119 — what a served model is to the production slot: the slot's own
 * model ("production"), or another registered model shown in its place by
 * the owner's Mantua score switch ("score"). Null when the market
 * consensus is served: there is no model to describe.
 *
 * @param served what the analysis serves
 * @param slot what the production slot itself serves, before the score switch
 */
export function servedRole(served: Served, slot: Serving): "production" | "score" | null {
  if (served.source !== "model" || served.model === null) return null;
  return typeof slot === "object" && slot.model === served.model && slot.version === served.version
    ? "production"
    : "score";
}
