/**
 * Task 006 — the scorecards of one decision time: every Task 005 series
 * (three independent models, five specialists, Task 004's v_adjustments),
 * the 2025 sportsbook consensus at the same time, and — at kickoff − 1 h,
 * the time Task 003 used — the Task 003 registry versions on their
 * held-out 2025 season, plus the closing line itself. Market reference
 * for skill: the nflverse closing line, no vig.
 */

import type { BenchGame } from "../lib/benchmark/forecaster.ts";
import { decisionTime } from "../lib/benchmark/harness.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { forecasterForVersion } from "../lib/benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import { SEGMENT_ORDER, toGameForecasts } from "../lib/calibration/game-rows.ts";
import {
  buildScorecard,
  type GameForecast,
  type Scorecard,
  type ScorecardMeta,
} from "../lib/calibration/scorecard.ts";
import { POOLED } from "../lib/models/model-eval.ts";
import type { ModelsResult } from "../lib/models/model-run.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import { sameGames } from "../lib/calibration/same-games.ts";

export const CLOSING = "closing line (nflverse, no vig)";
const DECISION = { report: "kickoff − 24 h", inactives: "kickoff − 1 h" } as const;

export interface CardInputs {
  games: readonly BenchGame[];
  closing: ReadonlyMap<string, number>;
  base: ReadonlyMap<number, number>;
  consensusVersion: string;
  seed: number;
  resamples: number;
}

export interface CardWithRows {
  card: Scorecard;
  rows: GameForecast[];
}

export async function cardsFor(r: ModelsResult, x: CardInputs): Promise<CardWithRows[]> {
  const decision = DECISION[r.mode];
  const meta = (
    forecaster: string,
    version: string,
    kind: string,
    seasons: number[],
  ): ScorecardMeta => ({
    forecaster,
    version,
    kind,
    decision,
    source: "backtest",
    seasons,
    market: CLOSING,
  });
  const card = (m: ScorecardMeta, preds: ReadonlyMap<string, number>, market = x.closing) => {
    const rows = toGameForecasts(preds, r.rows, m.seasons, market, x.base);
    const segmentOrder = { ...SEGMENT_ORDER, season: m.seasons.map(String) };
    return {
      card: buildScorecard(m, rows, { seed: x.seed, resamples: x.resamples, segmentOrder }),
      rows,
    };
  };
  const out = r.series.map((s) => {
    const reg = REGISTRY.find((e) => e.name === s.name);
    const version =
      reg?.version ?? (s.name === "v_adjustments" ? "Task 004 (Elo + home + QB)" : "Task 004 Elo");
    return card(meta(s.name, version, s.kind, POOLED), s.predictions);
  });
  out.push(
    card(meta("sportsbook consensus", x.consensusVersion, "market", [2025]), r.consensus2025),
  );
  if (r.mode !== "inactives") return out;
  out.push(
    card(
      { ...meta(CLOSING, "nflverse games.csv", "market", POOLED), decision: "closing" },
      x.closing,
      new Map(),
    ),
  );
  const split = declareThreeWaySplit([2020, 2021, 2022], [2023, 2024], [2025]);
  const d = { kind: "offset" as const, hoursBefore: 1 };
  for (const v of Object.values(MODEL_VERSIONS)) {
    const f = await forecasterForVersion(v, x.games, split, d);
    const preds = new Map<string, number>();
    for (const g of x.games.filter((y) => y.season === 2025)) {
      const p = await f.predict(g.gameId, decisionTime(g, d));
      if (p) preds.set(g.gameId, p.pHomeWin);
    }
    out.push(
      card(
        meta(
          v.name,
          JSON.stringify({ ...v.overrides, calibrator: v.calibrator }),
          "estimator version (Task 003)",
          [2025],
        ),
        preds,
      ),
    );
  }
  return out;
}

/** Per decision time: the five-season forecasters with the closing line, then every forecaster with it. */
export function sameGameViews(entries: readonly CardWithRows[], seed: number, resamples: number) {
  const closing = entries.filter((e) => e.card.meta.decision === "closing");
  const toEntry = (e: CardWithRows) => ({
    forecaster: e.card.meta.forecaster,
    decision: e.card.meta.decision,
    rows: e.rows,
  });
  return Object.values(DECISION).flatMap((d) => {
    const at = entries.filter((e) => e.card.meta.decision === d);
    const multi = at.filter((e) => e.card.meta.seasons.length > 1);
    return [
      {
        title: `${d}: five-season forecasters`,
        result: sameGames([...multi, ...closing].map(toEntry), seed, resamples),
      },
      {
        title: `${d}: every forecaster`,
        result: sameGames([...at, ...closing].map(toEntry), seed, resamples),
      },
    ];
  });
}
