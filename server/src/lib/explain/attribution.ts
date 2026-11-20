/**
 * Task 009 — a model's gap to the market, split by factor. With the
 * model's terms c_f and the market-implied terms m_f (market-model.ts):
 *   d_f = c_f − m_f,  residual = (model log-odds − Σ c_f) − (market log-odds − Σ m_f)
 * so Σ d_f + residual = model log-odds − market log-odds exactly. The
 * residual is always reported, with its two named parts. Pure.
 */

import { byFactor, FACTORS, type Factor, type ModelTerms, type Term } from "./vocabulary.ts";

export interface MarketTerms {
  /** The market's log-odds. */
  logit: number;
  terms: Term[];
}

export interface FactorGap {
  model: number;
  market: number;
  diff: number;
}

export interface GapAttribution {
  model: string;
  /** model log-odds − market log-odds. */
  gap: number;
  byFactor: Record<Factor, FactorGap>;
  residual: { value: number; parts: { name: string; value: number }[] };
}

export const MARKET_UNEXPLAINED = "market price no shared input explains";
export const MODEL_UNRECONSTRUCTED = "model log-odds not reconstructed by its terms";

export function decomposeGap(model: ModelTerms, market: MarketTerms): GapAttribution {
  const c = byFactor(model.terms);
  const m = byFactor(market.terms);
  const out = {} as Record<Factor, FactorGap>;
  let cs = 0;
  let ms = 0;
  for (const f of FACTORS) {
    out[f] = { model: c[f], market: m[f], diff: c[f] - m[f] };
    cs += c[f];
    ms += m[f];
  }
  const modelPart = model.logit - cs;
  const marketPart = -(market.logit - ms);
  return {
    model: model.model,
    gap: model.logit - market.logit,
    byFactor: out,
    residual: {
      value: modelPart + marketPart,
      parts: [
        { name: MARKET_UNEXPLAINED, value: marketPart },
        { name: MODEL_UNRECONSTRUCTED, value: modelPart },
      ],
    },
  };
}

/** Σ diffs + residual − gap; 0 up to rounding. */
export const sumCheck = (g: GapAttribution): number =>
  FACTORS.reduce((s, f) => s + g.byFactor[f].diff, 0) + g.residual.value - g.gap;
