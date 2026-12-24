/**
 * R4 — the stored correlation models, the only ones the portfolio
 * analysis uses as estimates. Task 024 stores one versioned model, fitted
 * on NFL games (`docs/exposure/correlation-model.json`, through
 * `exposure/correlation-model.ts`); the version fitted at or before as_of
 * is read, as `exposure/get-exposure.ts` reads it. Every other league has
 * none.
 *
 * A model read here is frozen and marked with its league. `dependency.ts`
 * takes an estimate only from a marked model used for that league, so a
 * model from anywhere else gives no estimate and its pairs carry the
 * conservative fallback correlation. A file that cannot be read gives no
 * model, with the same result.
 *
 * WHAT THE STORED MODEL SAYS: version 1 estimates zero correlation for
 * every kind of NFL pair, and from enough pairs to count as supported. So
 * NFL games are taken as independent in the conservative run too: a
 * portfolio of NFL positions only gets no conservative uplift. Read-only.
 */

import {
  CORRELATION_MODEL_LEAGUE,
  modelAt,
  readModels,
  type CorrelationModel,
} from "../exposure/correlation-model.ts";
import { isTestKitObject } from "./context.ts";

const STORED = new WeakMap<object, string>();

const deepFreeze = <T>(x: T): T => {
  if (x !== null && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    Object.values(x).forEach(deepFreeze);
  }
  return x;
};

/** Whether a model is the stored one of this league (or one the test kit registered). */
export const isStoredModel = (m: CorrelationModel, league: string): boolean =>
  STORED.get(m) === league || isTestKitObject(m);

/**
 * @param asOf unix ms
 * @returns each league's stored model in force at as_of, or null when none was
 */
export function storedModelsAt(asOf: number): ReadonlyMap<string, CorrelationModel | null> {
  let model: CorrelationModel | null;
  try {
    model = modelAt(readModels(), asOf);
  } catch {
    // no readable model: every pair falls to the conservative assumption
    model = null;
  }
  if (model) STORED.set(deepFreeze(model), CORRELATION_MODEL_LEAGUE);
  return new Map([[CORRELATION_MODEL_LEAGUE, model]]);
}
