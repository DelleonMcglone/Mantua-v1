/**
 * Task 008 — the synthesis as a Task 002 forecaster, so the harness
 * benchmarks it like any other model. `predict` returns the synthesized
 * home-win probability (null without a market), good as of the market
 * point it used, with the full synthesis output as metadata.
 */

import type { Forecast, Forecaster } from "../benchmark/forecaster.ts";
import { synthesize, type SynthDeps } from "./synthesize.ts";

export class SynthesisForecaster implements Forecaster {
  readonly source = "synthesis";
  readonly version: string;
  private readonly deps: SynthDeps;

  constructor(deps: SynthDeps) {
    this.deps = deps;
    this.version = deps.version.id;
  }

  async predict(gameId: string, asOf: number): Promise<Forecast | null> {
    const out = await synthesize(gameId, asOf, this.deps);
    if (out.p === null) return null;
    return {
      pHomeWin: out.p,
      asOf: Math.min(asOf, out.marketAsOf ?? asOf),
      source: this.source,
      metadata: { ...out },
    };
  }
}
