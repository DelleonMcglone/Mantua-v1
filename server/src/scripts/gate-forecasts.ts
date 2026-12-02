/**
 * Task 011 — every candidate's 2025 forecasts at one decision time, built
 * exactly as Task 007's development setup builds them (walk-forward from
 * 2016; Task 003 versions with their 2016–2018 / 2019–2020 split), from
 * whatever data it is given — so the look-ahead audit can build them from
 * the full data and from data truncated at a forecast's as_of.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { forecasterForVersion } from "../lib/benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import { buildModelSeries, DEV_PLAN } from "../lib/models/model-series.ts";
import type { ModelData } from "./models-data.ts";

export const TEST = 2025;

/** @param only game ids to forecast with the Task 003 versions (all 2025 games when omitted) */
export async function forecastsOf(
  d: ModelData,
  mode: DecisionMode,
  only?: ReadonlySet<string>,
): Promise<Map<string, Map<string, number>>> {
  const extra = {
    eff: { linesBySeason: d.linesBySeason, kickoffOf: d.ctx.kickoffOf },
    teamStats: d.teamStats,
    closing: d.closing,
  };
  const { series } = await buildModelSeries(d.ctx, extra, mode, [TEST], DEV_PLAN);
  const out = new Map(series.map((s) => [s.name, new Map(s.predictions)]));
  const split = declareThreeWaySplit([2016, 2017, 2018], [2019, 2020], [TEST]);
  const hours = OFFSET_MS[mode] / 3_600_000;
  const games = d.ctx.games.filter((g) => g.season === TEST && (!only || only.has(g.gameId)));
  for (const v of Object.values(MODEL_VERSIONS)) {
    const f = await forecasterForVersion(v, d.ctx.games, split, {
      kind: "offset",
      hoursBefore: hours,
    });
    const m = new Map<string, number>();
    for (const g of games) {
      const p = await f.predict(g.gameId, g.kickoffMs - OFFSET_MS[mode]);
      if (p) m.set(g.gameId, p.pHomeWin);
    }
    out.set(v.name, m);
  }
  return out;
}
