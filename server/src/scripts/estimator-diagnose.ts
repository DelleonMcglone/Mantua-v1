/**
 * Task 003 (D-155) — root-cause ablations for the estimator's favourite
 * bias, results only (2021–2025 by default): shrinkage priors, the
 * point-differential weight and cap, the form weight, home advantage, and
 * the Elo candidate's K, home and margin multiplier. One table per knob:
 * pooled Brier, calibration slope, sharpness, home residual, clamp share.
 *
 *   npm run estimator:diagnose -w @mantua/server -- seasons=2021-2025
 */

import { diagnoseBySeason, pooled, type SeasonDiagnostic } from "../lib/benchmark/diagnostics.ts";
import { fromCanonical, type Forecaster } from "../lib/benchmark/forecaster.ts";
import type { Decision } from "../lib/benchmark/harness.ts";
import { EloForecaster, LegacyEstimatorForecaster } from "../lib/benchmark/model-adapters.ts";
import { V_CURRENT } from "../lib/benchmark/versions.ts";
import { DEFAULT_ELO } from "../lib/forecast/elo.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

const f = (n: number | null, d = 4): string => (n === null ? "—" : n.toFixed(d));
const decision: Decision = { kind: "offset", hoursBefore: 1 };

function row(label: string, rows: readonly SeasonDiagnostic[]): string {
  const bySeason = rows
    .map((r) => `${String(r.season)}: ${f(r.brier)}/${f(r.slope, 2)}`)
    .join("; ");
  return `| ${label} | ${f(pooled(rows, "brier"))} | ${f(pooled(rows, "slope"), 3)} | ${f(pooled(rows, "sharpness"), 3)} | ${f(pooled(rows, "homeResidual"), 3)} | ${f(pooled(rows, "clampedShare"), 3)} | ${bySeason} |`;
}

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2021-2025"));
  const games = (await fetchSchedule([seasons[0] - 1, ...seasons])).map(fromCanonical);
  const header =
    "| Variant | Brier | Slope | Sharpness | Home residual | Clamped | Per season Brier/slope |\n| --- | --- | --- | --- | --- | --- | --- |";
  const run = async (label: string, model: Forecaster) =>
    row(label, await diagnoseBySeason(games, model, seasons, decision));
  const legacy = (over: Record<string, number>) =>
    new LegacyEstimatorForecaster(games, { ...V_CURRENT.overrides, ...over });
  const tables: [string, [string, Forecaster][]][] = [
    [
      "Shrinkage priors (v_current otherwise)",
      [
        ["record prior 0", legacy({ recordPriorGames: 0 })],
        ["record prior 4", legacy({ recordPriorGames: 4 })],
        ["record prior 8 (v_current)", legacy({})],
        ["record prior 16", legacy({ recordPriorGames: 16 })],
        ["form prior 0", legacy({ formPriorGames: 0 })],
        ["form prior 6", legacy({ formPriorGames: 6 })],
      ],
    ],
    [
      "Link scale: record and form gap weights",
      [
        ["record gap 2500", legacy({ recordGapBps: 2500 })],
        ["record gap 5000 (v_current)", legacy({})],
        ["record gap 7500", legacy({ recordGapBps: 7500 })],
        ["record gap 10000", legacy({ recordGapBps: 10000 })],
        ["form gap 0", legacy({ formGapBps: 0 })],
        ["form gap 1000", legacy({ formGapBps: 1000 })],
      ],
    ],
    [
      "Point differential (off in v_current)",
      [
        ["margin 100/pt cap 1500", legacy({ marginBpsPerPoint: 100 })],
        ["margin 200/pt cap 1500", legacy({ marginBpsPerPoint: 200 })],
        ["margin 200/pt cap 3000", legacy({ marginBpsPerPoint: 200, marginCapBps: 3000 })],
        ["margin 300/pt cap 1500", legacy({ marginBpsPerPoint: 300 })],
        ["margin 200/pt, form 1000 (D-154)", legacy({ marginBpsPerPoint: 200, formGapBps: 1000 })],
      ],
    ],
    [
      "Home advantage",
      [
        ["home 150", legacy({ homeAdvantageBps: 150 })],
        ["home 250 (v_current)", legacy({})],
        ["home 350", legacy({ homeAdvantageBps: 350 })],
      ],
    ],
    [
      "Elo candidate parameters (walk-forward from the season before)",
      [
        ["Elo K 10", new EloForecaster(games, [seasons[0] - 1], { ...DEFAULT_ELO, k: 10 })],
        ["Elo K 20 (default)", new EloForecaster(games, [seasons[0] - 1])],
        ["Elo K 30", new EloForecaster(games, [seasons[0] - 1], { ...DEFAULT_ELO, k: 30 })],
        ["Elo home 30", new EloForecaster(games, [seasons[0] - 1], { ...DEFAULT_ELO, home: 30 })],
        [
          "Elo no margin multiplier",
          new EloForecaster(games, [seasons[0] - 1], { ...DEFAULT_ELO, mov: false }),
        ],
      ],
    ],
  ];
  for (const [title, variants] of tables) {
    console.log(`\n### ${title}\n\n${header}`);
    for (const [label, model] of variants) console.log(await run(label, model));
  }
}

main().catch((e: unknown) => {
  console.error(errorText(e));
  process.exit(1);
});
