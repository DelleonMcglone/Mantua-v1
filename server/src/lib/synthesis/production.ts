/**
 * Task 008 — the production synthesis version for one decision time. The
 * gate decides who is eligible; with nobody eligible the version is
 * "market only" with no weights and no resamples. Otherwise the
 * pre-registered chosen method is fitted on every completed season's
 * out-of-sample rows (the refit schedule), with the seeded bootstrap for
 * the intervals. The served season is the evaluation window, so the fit
 * can never touch it.
 */

import { bootstrapWeights } from "../uncertainty/weight-bootstrap.ts";
import { MARKET_ONLY } from "./combine.ts";
import { fitMethod } from "./methods.ts";
import type { Gate, MethodName, SynthRow, SynthesisVersion } from "./types.ts";

export interface ProductionInput {
  rows: readonly SynthRow[];
  gate: Gate;
  /** The method the pre-registered rule chose (used only if a model is eligible). */
  method: MethodName;
  trainSeasons: readonly number[];
  served: number;
  market: string;
  seed: number;
  resamples: number;
}

export function productionVersion(i: ProductionInput): Omit<SynthesisVersion, "id"> {
  const rows = i.rows.filter((r) => i.trainSeasons.includes(r.season));
  const common = {
    decision: i.gate.decision,
    gate: i.gate,
    training: { seasons: [...i.trainSeasons], rows: rows.length, market: i.market },
    seed: i.seed,
  };
  if (i.gate.eligible.length === 0)
    return {
      ...common,
      method: "market only",
      lambda: null,
      weights: MARKET_ONLY,
      samples: [],
      resamples: 0,
    };
  const f = fitMethod(i.method, rows, i.gate.eligible, [i.served]);
  const lambda = f.lambda === "∞" ? Infinity : f.lambda === null ? null : Number(f.lambda);
  const samples =
    lambda === null
      ? []
      : bootstrapWeights(
          rows,
          { models: i.gate.eligible, lambda, evaluation: [i.served] },
          { seed: i.seed, resamples: i.resamples },
        );
  return {
    ...common,
    method: i.method,
    lambda: f.lambda,
    weights: f.weights,
    samples,
    resamples: i.resamples,
  };
}
