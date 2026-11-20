/**
 * Task 009 — one decision time's cases: for every game of the given
 * seasons and every model with terms, the gap to the market split by
 * factor (market-implied model fitted on earlier seasons only), the
 * classification with its evidence, the market's move after the model's
 * forecast (when snapshots exist) and the later line move toward the model
 * (closing line value).
 */

import type { FeatureRow } from "../lib/adjust/features.ts";
import type { AdjustContext } from "../lib/adjust/context.ts";
import { decomposeGap, type GapAttribution } from "../lib/explain/attribution.ts";
import { classify, type Classification } from "../lib/explain/classify.ts";
import { fitMarketModel, marketTerms, type MarketFit } from "../lib/explain/market-model.ts";
import { inputsOf } from "../lib/explain/terms/inputs.ts";
import type { MarketMove } from "../lib/explain/timing.ts";
import { unconfirmedInputs, type Unconfirmed } from "../lib/explain/unconfirmed.ts";
import type { ModelTerms } from "../lib/explain/vocabulary.ts";
import { toLogit } from "../lib/synthesis/terms.ts";

export interface ModelCase {
  model: string;
  p: number;
  gap: GapAttribution;
  classification: Classification;
  move: MarketMove | null;
  unconfirmed: Unconfirmed[];
}

export interface GameCase {
  set: string;
  decision: string;
  gameId: string;
  season: number;
  /** When the explanation is made (kickoff − the set's offset). */
  asOf: number;
  /** When the models' forecasts were made. */
  modelAsOf: number;
  y: 0 | 1 | null;
  market: number;
  /** logit(close) − logit(market at as_of), or null when not measured. */
  lineMove: number | null;
  models: ModelCase[];
}

export interface SetInput {
  set: string;
  decision: string;
  ctx: AdjustContext;
  rows: readonly FeatureRow[];
  terms: ReadonlyMap<string, ReadonlyMap<string, ModelTerms>>;
  seasons: readonly number[];
  market: ReadonlyMap<string, number>;
  fits: ReadonlyMap<number, MarketFit>;
  moves?: ReadonlyMap<string, MarketMove>;
  close?: ReadonlyMap<string, number>;
  /** Offset of the models' forecast before kickoff, for the unconfirmed-input rule. */
  checkUnconfirmedAtMs: number | null;
  /** Offset of the explanation time before kickoff. */
  asOfOffsetMs: number;
  /** Offset of the models' forecast time before kickoff. */
  modelOffsetMs: number;
  /** A fixed explanation and forecast time instead of the offsets (the live slate: now). */
  asOfAt?: number;
}

/** One market-implied fit per season, each on the closing line of the seasons before it. */
export function marketFits(
  rows: readonly FeatureRow[],
  closing: ReadonlyMap<string, number>,
  seasons: readonly number[],
  first: number,
) {
  const mr = rows.flatMap((r) => {
    const c = closing.get(r.gameId);
    return c === undefined ? [] : [{ season: r.season, x: r.x, marketLogit: toLogit(c) }];
  });
  return new Map(
    seasons.map((s) => [
      s,
      fitMarketModel(
        mr,
        Array.from({ length: s - first }, (_, i) => first + i),
        1,
      ),
    ]),
  );
}

export function casesFor(i: SetInput): GameCase[] {
  const games = new Map(i.ctx.games.map((g) => [g.gameId, g]));
  return i.rows.flatMap((r) => {
    const m = i.market.get(r.gameId);
    const fit = i.fits.get(r.season);
    const g = games.get(r.gameId);
    if (!i.seasons.includes(r.season) || m === undefined || !fit || !g) return [];
    const mt = marketTerms(fit, r.x, toLogit(m), r.season);
    const unconfirmed =
      i.checkUnconfirmedAtMs === null
        ? []
        : unconfirmedInputs(i.ctx, g, i.asOfAt ?? g.kickoffMs - i.checkUnconfirmedAtMs);
    const move = i.moves?.get(r.gameId) ?? null;
    const models = [...i.terms].flatMap(([model, byGame]) => {
      const t = byGame.get(r.gameId);
      if (!t) return [];
      const gap = decomposeGap(t, mt);
      const classification = classify({ gap, inputs: inputsOf(model), move, unconfirmed });
      return [{ model, p: 1 / (1 + Math.exp(-t.logit)), gap, classification, move, unconfirmed }];
    });
    const c = i.close?.get(r.gameId);
    return [
      {
        set: i.set,
        decision: i.decision,
        gameId: r.gameId,
        season: r.season,
        asOf: i.asOfAt ?? g.kickoffMs - i.asOfOffsetMs,
        modelAsOf: i.asOfAt ?? g.kickoffMs - i.modelOffsetMs,
        y: r.y,
        market: m,
        lineMove: c === undefined ? null : toLogit(c) - toLogit(m),
        models,
      },
    ];
  });
}
