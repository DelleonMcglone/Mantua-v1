/**
 * Task 006 — calibration scorecards for the market and every registered
 * model, both decision times, from the shared calibration module.
 *
 *   npm run calibration:scorecards -w @mantua/server -- [data=<nflverse cache dir>] [resamples=2000] [out=../docs/benchmarks]
 *
 * Reuses the Task 005 run (walk-forward 2018–2025 from 2016, scored on
 * 2021–2025) for the models, the Task 001 tables for the 2025 consensus,
 * and the Task 003 registry. Writes report.md (comparison first, then one
 * section per scorecard), run.json (schema-versioned, every scorecard and
 * the comparison) and two SVG charts per scorecard. Backtest only: live
 * forecasts are scored by `calibration:score-live` and never mixed in.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { outcomeOf } from "../lib/benchmark/forecaster.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { DEFAULT_SEED } from "../lib/calibration/bootstrap.ts";
import { comparisonMd, comparisonRows } from "../lib/calibration/comparison.ts";
import { baseRates } from "../lib/calibration/game-rows.ts";
import { writeRun } from "../lib/calibration/run-writer.ts";
import { sameGamesMd } from "../lib/calibration/same-games.ts";
import { FIRST, runModels } from "../lib/models/model-run.ts";
import { cardsFor, CLOSING, sameGameViews, type CardWithRows } from "./calibration-cards.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const resamples = Number(arg("resamples", "2000"));
  const { ctx, linesBySeason, teamStats, closing } = await loadModelData(dir);
  const ids = ctx.games.filter((g) => g.season === 2025).map((g) => g.gameId);
  const { loader, data, version } = await loadConsensus(db, ids);
  const base = baseRates(
    ctx.games.map((g) => ({ season: g.season, y: outcomeOf(g) })),
    FIRST,
  );
  const inputs = {
    games: ctx.games,
    closing,
    base,
    consensusVersion: version,
    seed: DEFAULT_SEED,
    resamples,
  };
  const entries: CardWithRows[] = [];
  for (const mode of ["report", "inactives"] as const) {
    const market = new MarketConsensusForecaster(
      loader,
      { kind: "offset", hoursBefore: OFFSET_MS[mode] / 3_600_000 },
      version,
    );
    const r = await runModels(
      ctx,
      { eff: { linesBySeason, kickoffOf: ctx.kickoffOf }, teamStats, closing },
      mode,
      market,
      DEFAULT_SEED,
    );
    entries.push(...(await cardsFor(r, inputs)));
    console.log(`${mode}: ${String(entries.length)} scorecards`);
  }
  const cards = entries.map((e) => e.card);
  const same = sameGameViews(entries, DEFAULT_SEED, resamples);
  const gamesCsvSha256 = createHash("sha256")
    .update(readFileSync(join(dir, "games.csv")))
    .digest("hex")
    .slice(0, 16);
  const written = writeRun(
    resolve(arg("out", "../docs/benchmarks")),
    {
      prefix: "calibration",
      title: "Calibration scorecards",
      intro: `Backtest only. Seed ${String(DEFAULT_SEED)}, ${String(resamples)} bootstrap resamples per interval. Models walk-forward from ${String(FIRST)}, scored on 2021–2025; the 2025 consensus and the Task 003 versions on 2025 only. Market reference for skill: ${CLOSING}. Definitions and verdict rules: docs/metrics.md.`,
      provenance: {
        consensus: data,
        nflverseGamesCsvSha256: gamesCsvSha256,
        closingGames: closing.size,
        source: "backtest",
      },
      extraSections: ["## Same games", "", ...same.map((v) => sameGamesMd(v.title, v.result))],
      extra: { sameGames: same },
      seed: DEFAULT_SEED,
      resamples,
    },
    cards,
  );
  console.log(comparisonMd(comparisonRows(cards)));
  console.log(`written: ${written}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
