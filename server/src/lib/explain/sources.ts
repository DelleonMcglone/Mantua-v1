/**
 * Task 009 — the sources a disagreement is classified by: "team rating"
 * groups team strength, efficiency and recent form (each model's own
 * measure of how good the teams are) with the market's price that no
 * shared input explains (the market's own rating beyond Elo); every other
 * factor is its own source; the residual is only the model's
 * unreconstructed part. The attribution itself is unchanged. Pure.
 */

import { MARKET_UNEXPLAINED, MODEL_UNRECONSTRUCTED, type GapAttribution } from "./attribution.ts";
import { FACTORS, type Factor } from "./vocabulary.ts";

export const RATING = "team rating";
export const RATING_FACTORS: readonly Factor[] = ["team strength", "efficiency", "recent form"];

export type Source = Factor | typeof RATING | "residual";

export interface Src {
  source: Source;
  model: number;
  market: number;
  d: number;
}

/** The classification sources: team rating (grouped), each other factor, and the model residual. */
export function sources(g: GapAttribution): Src[] {
  const part = (n: string) => g.residual.parts.find((p) => p.name === n)?.value ?? 0;
  const rated = RATING_FACTORS.map((f) => g.byFactor[f]);
  const eps = part(MARKET_UNEXPLAINED);
  const rating = {
    source: RATING as Source,
    model: rated.reduce((s, x) => s + x.model, 0),
    market: rated.reduce((s, x) => s + x.market, 0) - eps,
    d: rated.reduce((s, x) => s + x.diff, 0) + eps,
  };
  const others = FACTORS.filter((f) => !RATING_FACTORS.includes(f)).map((f) => ({
    source: f,
    ...g.byFactor[f],
    d: g.byFactor[f].diff,
  }));
  return [
    rating,
    ...others,
    {
      source: "residual",
      model: part(MODEL_UNRECONSTRUCTED),
      market: 0,
      d: part(MODEL_UNRECONSTRUCTED),
    },
  ];
}
