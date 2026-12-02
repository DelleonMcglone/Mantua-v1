/**
 * Task 005 — one forecaster's numbers, results only: pooled walk-forward
 * scores and calibration (2021–2025), skill against the closing line
 * (paired, per game), and the information-beyond-market test — against the
 * closing line over 2021–2025, and, as a confirmation, against the 2025
 * consensus at the decision time with the regression fitted on 2018–2024.
 * Specialists are tested on the games where they spoke. Pure.
 */

import { expectedCalibrationError } from "../calibration/reliability.ts";
import {
  pairedDelta,
  pool,
  scoreLine,
  type PairedDelta,
  type ScoreLine,
} from "../adjust/adj-eval.ts";
import type { FeatureRow } from "../adjust/features.ts";
import type { WalkForward } from "./fit-select.ts";
import { infoBeyondMarket, type InfoResult, type InfoRow } from "./info-test.ts";
import { SPECIALISTS, type SpecialistOutput, type SpecialistRun } from "./specialists.ts";

export interface Series {
  name: string;
  kind: "independent" | "specialist" | "reference";
  predictions: ReadonlyMap<string, number>;
  /** Log-odds the information test adds to the market (a specialist's adjustment). */
  signal: ReadonlyMap<string, number>;
  /** Games the forecaster had something to say about (all games for non-specialists). */
  speaking: ReadonlySet<string> | null;
}

export interface SeriesResult {
  name: string;
  kind: Series["kind"];
  pooled: ScoreLine;
  ece: number | null;
  vsClosing: PairedDelta;
  info: InfoResult;
  infoConsensus2025: InfoResult | null;
  speakingN: number;
}

export const POOLED = [2021, 2022, 2023, 2024, 2025];
const logit = (p: number) => Math.log(p / (1 - p));

export function evaluateSeries(
  s: Series,
  rows: readonly FeatureRow[],
  closing: ReadonlyMap<string, number>,
  consensus2025: ReadonlyMap<string, number>,
  seed: number,
): SeriesResult {
  const test = rows.filter((r) => POOLED.includes(r.season));
  const mine = pool(s.predictions, test);
  const market = pool(new Map([...closing].filter(([id]) => s.predictions.has(id))), test);
  const infoRows = (useConsensus: boolean): InfoRow[] =>
    rows.flatMap((r) => {
      const sig = s.signal.get(r.gameId);
      const m =
        useConsensus && r.season === 2025 ? consensus2025.get(r.gameId) : closing.get(r.gameId);
      if (
        r.y === null ||
        sig === undefined ||
        m === undefined ||
        (s.speaking && !s.speaking.has(r.gameId))
      )
        return [];
      return [{ gameId: r.gameId, season: r.season, y: r.y, market: m, signal: sig }];
    });
  return {
    name: s.name,
    kind: s.kind,
    pooled: scoreLine(mine, seed),
    ece: expectedCalibrationError(mine.map((r) => ({ p: r.p, y: r.y }))),
    vsClosing: pairedDelta(mine, market, seed),
    info: infoBeyondMarket(infoRows(false), POOLED, 2018, seed),
    infoConsensus2025: consensus2025.size
      ? infoBeyondMarket(infoRows(true), [2025], 2018, seed)
      : null,
    speakingN: s.speaking
      ? test.filter((r) => s.speaking?.has(r.gameId) && r.y !== null).length
      : mine.length,
  };
}

/** A probability forecaster as a series whose signal is its own log-odds. */
export function asSeries(
  name: string,
  kind: Series["kind"],
  predictions: ReadonlyMap<string, number>,
): Series {
  return {
    name,
    kind,
    predictions,
    signal: new Map(
      [...predictions].map(([id, p]) => [id, logit(Math.min(1 - 1e-4, Math.max(1e-4, p)))]),
    ),
    speaking: null,
  };
}

/** Every forecaster of the run as a series: independent models, the five specialists, v_adjustments. */
export function buildSeries(
  indep: Readonly<Record<string, WalkForward>>,
  spec: SpecialistRun,
  vadj: ReadonlyMap<string, number>,
): Series[] {
  return [
    ...Object.entries(indep).map(([name, wf]) => asSeries(name, "independent", wf.predictions)),
    asSeries(
      "elo",
      "specialist",
      new Map([...(spec.outputs.get("elo") ?? [])].map(([id, o]) => [id, o.p])),
    ),
    ...Object.keys(SPECIALISTS).map((name): Series => {
      const out = spec.outputs.get(name) ?? new Map<string, SpecialistOutput>();
      return {
        name,
        kind: "specialist",
        predictions: new Map([...out].map(([id, o]) => [id, o.p])),
        signal: new Map([...out].map(([id, o]) => [id, o.adjustment])),
        speaking: new Set([...out].filter(([, o]) => !o.silent).map(([id]) => id)),
      };
    }),
    asSeries("v_adjustments", "reference", vadj),
  ];
}
