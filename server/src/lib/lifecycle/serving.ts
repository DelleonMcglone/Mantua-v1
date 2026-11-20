/**
 * Task 010 — what the serving path shows for one side of one game. While
 * the slot's production model is the deployed estimator, its probability;
 * on the kill switch, a demotion, or no approved production model, the
 * market consensus, with a statement saying so; and a production entry the
 * serving path cannot run (any model but the estimator) is never served —
 * market consensus instead. No shadow model's output is ever an input
 * here. Pure.
 */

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
 */
export function serve(serving: Serving, estimatorBps: number, marketBps: number | null): Served {
  if (typeof serving === "object" && serving.model === PRODUCTION_ESTIMATOR)
    return {
      bps: estimatorBps,
      source: "model",
      model: serving.model,
      version: serving.version,
      statement: `Mantua's production model (${serving.model}) for NFL win probability.`,
    };
  const why =
    typeof serving === "object"
      ? `The registered production model ${serving.model} has no serving implementation: this is the market consensus.`
      : CONSENSUS;
  return { bps: marketBps, source: "market consensus", model: null, version: null, statement: why };
}
