/**
 * Task 119 — Mantua's forecast record for a reliability chart, from the
 * scored forecast ledger behind the public `/api/calibration` feed.
 *
 * Shadow-model and checkpoint rows are another model's and are left out
 * (Task 090): nothing of the feed's `shadow` section is returned. One
 * forecast per game (the latest made before kickoff, turned to the home
 * side, `homeViews`), and only settled games that carried a reference
 * price when the forecast was made, so the model and the baseline are
 * scored on exactly the same games. Ten-point bands with their games, both
 * Brier scores with the paired difference and its label, and whether the
 * games are enough to draw a conclusion. Pure.
 */
import { bootstrapMeanCi } from "../calibration/bootstrap.ts";
import { calibrationErrors, MIN_BIN_N, reliabilityTable } from "../calibration/reliability.ts";
import { lossBrier } from "../calibration/scores.ts";
import { labelFor } from "../season/noise.ts";
import { AUTONOMY_RULES } from "./autonomy-config.ts";
import {
  CALIBRATION_MODEL,
  CALIBRATION_USE,
  type CalibrationBand,
  type CalibrationRecord,
  type CalibrationScope,
} from "./calibration-types.ts";
import { homeViews, type HomeView } from "./home-gap.ts";
import { referenceBpsOf, type ScoredRecord } from "./scoring.ts";
import { EVALUATION_SOURCES } from "./team-strength/shadow-report.ts";

/** Fewest scored games behind a reliability chart: the autonomy rules' minimum for one band. */
export const MIN_CALIBRATION_GAMES = AUTONOMY_RULES.minSettledPerBand;

const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const meanOf = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : round4(xs.reduce((s, x) => s + x, 0) / xs.length);

type Matched = HomeView & { bookHomeBps: number };

function bands(views: readonly Matched[]): {
  bins: CalibrationBand[];
  calibrationErrorBps: number | null;
} {
  const table = reliabilityTable(views.map((v) => ({ p: v.agentHomeBps / 10_000, y: v.homeWon })));
  const ece = calibrationErrors(table).ece;
  return {
    calibrationErrorBps: ece === null ? null : Math.round(ece * 10_000),
    bins: table.flatMap((b, i) =>
      b.n === 0 || b.meanP === null || b.hitRate === null
        ? []
        : [
            {
              fromBps: i * 1000,
              toBps: (i + 1) * 1000,
              games: b.n,
              meanPredictedBps: Math.round(b.meanP * 10_000),
              observedBps: Math.round(b.hitRate * 10_000),
              thin: b.n < MIN_BIN_N,
            },
          ],
    ),
  };
}

function brierOf(views: readonly Matched[]): CalibrationRecord["brier"] {
  const model = views.map((v) => lossBrier(v.agentHomeBps / 10_000, v.homeWon));
  const baseline = views.map((v) => lossBrier(v.bookHomeBps / 10_000, v.homeWon));
  const ci = bootstrapMeanCi(model.map((x, n) => x - baseline[n]));
  const difference = ci ? { value: round4(ci.mean), lo: round4(ci.lo), hi: round4(ci.hi) } : null;
  return {
    games: views.length,
    model: meanOf(model),
    baseline: meanOf(baseline),
    difference,
    label: labelFor(difference, 0, views.length, MIN_CALIBRATION_GAMES, {
      above: "agent worse",
      below: "agent better",
    }),
  };
}

/**
 * @param all the scored ledger (`readScoredRecords`)
 * @param scope the optional league and model version
 * @param nowMs the time of the call
 */
export function calibrationRecord(
  all: readonly ScoredRecord[],
  scope: CalibrationScope,
  nowMs: number,
): CalibrationRecord {
  const records = all.filter(
    (r) =>
      !EVALUATION_SOURCES.has(r.source) &&
      (scope.league === undefined || r.league === scope.league),
  );
  // The latest pregame view that carried a reference price, as the season
  // track record picks it: a later view without one does not drop the game.
  const matched = homeViews(records.filter((r) => referenceBpsOf(r) !== null)).filter(
    (v): v is Matched => v.bookHomeBps !== null,
  );
  const views = homeViews(records);
  const scored = new Set(views.map((v) => v.providerEventId));
  // A forecast made after kickoff is never scored, so it is not waiting on anything.
  const pending = new Set(
    records
      .filter(
        (r) => r.outcome === null && !r.voided && !r.afterKickoff && !scored.has(r.providerEventId),
      )
      .map((r) => r.providerEventId),
  );
  const byVersion = new Map<string, number>();
  for (const v of matched) byVersion.set(v.modelVersion, (byVersion.get(v.modelVersion) ?? 0) + 1);
  return {
    status: "ok",
    generatedAt: new Date(nowMs).toISOString(),
    scope: { league: scope.league ?? null },
    model: CALIBRATION_MODEL,
    period:
      matched.length === 0
        ? null
        : {
            from: matched[0].eventStartsAt.toISOString(),
            to: matched[matched.length - 1].eventStartsAt.toISOString(),
          },
    games: matched.length,
    leftOut: { noReference: views.length - matched.length, pending: pending.size },
    versions: [...byVersion.entries()]
      .map(([version, games]) => ({ version, games }))
      .sort((a, b) => b.games - a.games || a.version.localeCompare(b.version)),
    sufficient: matched.length >= MIN_CALIBRATION_GAMES,
    minimumGames: MIN_CALIBRATION_GAMES,
    minimumGamesPerBand: MIN_BIN_N,
    ...bands(matched),
    brier: brierOf(matched),
    perspective:
      "One forecast per game, by the feed's event id: the latest made before kickoff that carried a reference price, for the home team. Forecasts made after kickoff, voided games and unsettled games are not scored. A game the feed stored under two event ids counts as two.",
    baseline:
      "The reference price recorded with each forecast: the sportsbook line with the vig removed, else the Mantua pool price. Scored on the same games as the model.",
    use: CALIBRATION_USE,
  };
}
