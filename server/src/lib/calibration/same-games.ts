/**
 * Task 006 — every forecaster on exactly the same games. The per-card
 * comparison scores each forecaster on its own games; this view takes the
 * games every listed forecaster has a scored forecast for (the
 * intersection) and reports Brier, log loss, ECE, AUC, the calibration
 * slope and the paired Brier difference to the market on those games
 * only, so differences cannot come from different game sets. Pure.
 */

import { bootstrapMeanCi, type MeanCi } from "./bootstrap.ts";
import { calibrationFit } from "./logistic.ts";
import { ci, f, mci, table } from "./md-kit.ts";
import { expectedCalibrationError } from "./reliability.ts";
import type { GameForecast } from "./scorecard-types.ts";
import { auc, brier, logLoss, lossBrier } from "./scores.ts";

export interface SameGamesEntry {
  forecaster: string;
  decision: string;
  rows: readonly GameForecast[];
}

export interface SameGamesRow {
  forecaster: string;
  decision: string;
  brier: number | null;
  logLoss: number | null;
  ece: number | null;
  auc: number | null;
  slope: number | null;
  slopeCi: [number, number] | null;
  deltaBrierVsMarket: MeanCi | null;
}

export interface SameGames {
  games: number;
  rows: SameGamesRow[];
}

/**
 * @param entries the forecasters to compare; the game set is their intersection
 * @returns one row per entry on the shared games, best paired Brier difference first
 */
export function sameGames(
  entries: readonly SameGamesEntry[],
  seed: number,
  resamples: number,
): SameGames {
  const sets = entries.map((e) => new Set(e.rows.map((r) => r.gameId)));
  const common = new Set([...(sets.at(0) ?? [])].filter((id) => sets.every((s) => s.has(id))));
  const rows = entries.map((e): SameGamesRow => {
    const mine = e.rows.filter((r) => common.has(r.gameId));
    const fit = calibrationFit(mine);
    const paired = mine.flatMap((r) =>
      r.pMarket === null ? [] : [lossBrier(r.p, r.y) - lossBrier(r.pMarket, r.y)],
    );
    return {
      forecaster: e.forecaster,
      decision: e.decision,
      brier: brier(mine),
      logLoss: logLoss(mine),
      ece: expectedCalibrationError(mine),
      auc: auc(mine),
      slope: fit?.slope ?? null,
      slopeCi: fit?.slopeCi ?? null,
      deltaBrierVsMarket: bootstrapMeanCi(paired, { seed, resamples }),
    };
  });
  rows.sort(
    (a, b) => (a.deltaBrierVsMarket?.mean ?? Infinity) - (b.deltaBrierVsMarket?.mean ?? Infinity),
  );
  return { games: common.size, rows };
}

/** The same-games view as a Markdown section. */
export function sameGamesMd(title: string, s: SameGames): string {
  return [
    `### ${title} — ${String(s.games)} games every forecaster scored`,
    ``,
    table(
      [
        "Forecaster",
        "Decision",
        "Brier",
        "Log loss",
        "ECE",
        "AUC",
        "Slope [95% Fisher]",
        "Δ Brier vs market [95%]",
      ],
      s.rows.map((r) => [
        r.forecaster,
        r.decision,
        f(r.brier),
        f(r.logLoss),
        f(r.ece),
        f(r.auc, 3),
        `${f(r.slope, 2)} ${ci(r.slopeCi, 2)}`,
        mci(r.deltaBrierVsMarket),
      ]),
    ),
    ``,
  ].join("\n");
}
