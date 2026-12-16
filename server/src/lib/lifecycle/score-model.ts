/**
 * Beta iteration 5 (owner, 2026-12-07) — the Mantua score. Every NFL game
 * gets one number from one model, and the gap between that number and the
 * market price is shown as the edge. The owner chose the quarterback-aware
 * model (`v_adjustments`) for it.
 *
 * The score is a display decision, separate from the production slot: the
 * lifecycle log still names the slot's production model and its kill
 * switch, and nothing here promotes, restores or writes to it. With the
 * owner's switch on (`MANTUA_SCORE=1`), the user-facing analysis serves the
 * score model's stored current forecast the way a store-served production
 * model is served (serving.ts): same stored row, same age and kickoff
 * rules, the market consensus with the reason when it has no forecast. The
 * model must be registered in the lifecycle log, in shadow or production:
 * a retired or demoted-to-development version is never shown.
 *
 * Pure.
 */

import type { ModelRef, Replayed } from "./types.ts";
import { SLOT, type Serving } from "./slot-read.ts";

/** The model whose probability is the Mantua score. */
export const SCORE_MODEL = "v_adjustments";

/** Said beside every edge: what it is, and what it is not. */
export const EDGE_NOTE =
  "Model disagreement is Mantua's probability minus the market's for the same team, in percentage points. It is calculated the same way for every game. It is a difference between a model and a price, not an edge, not a guarantee and not advice: on past seasons this model has not beaten the closing line.";

/**
 * @param r the replayed lifecycle log
 * @returns the registered version of the score model that may be shown: the
 *   latest one in shadow or production, or null when there is none
 */
export function scoreModelOf(r: Replayed, slot: string = SLOT): ModelRef | null {
  const live = r.models.filter(
    (m) =>
      m.slot === slot &&
      m.model === SCORE_MODEL &&
      (m.state === "shadow" || m.state === "production"),
  );
  const m = live.at(-1);
  return m ? { model: m.model, version: m.version } : null;
}

/**
 * What the user-facing analysis serves.
 *
 * @param slot what the production slot serves
 * @param score the score model, or null when the switch is off or it is not registered
 */
export function scoreServing(slot: Serving, score: ModelRef | null): Serving {
  return score ?? slot;
}

export interface MantuaScore {
  /** Mantua's probability for the side, bps. */
  probabilityBps: number;
  /** The market's probability for the same side, bps; null when there is no price. */
  marketBps: number | null;
  /** probabilityBps − marketBps; null when there is no price. */
  edgeBps: number | null;
  /** The edge in percentage points, one decimal. */
  edgePoints: number | null;
}

/** One calculation for every market: the model's probability, the price, the difference. */
export function mantuaScore(probabilityBps: number, marketBps: number | null): MantuaScore {
  const edgeBps = marketBps === null ? null : probabilityBps - marketBps;
  return {
    probabilityBps,
    marketBps,
    edgeBps,
    edgePoints: edgeBps === null ? null : Math.round(edgeBps / 10) / 10,
  };
}
