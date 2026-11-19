/**
 * Task 006 — score the live forecasts once their games are final.
 *
 *   npm run calibration:score-live -w @mantua/server -- [data=<nflverse cache dir>] [backtest=<run.json>, default the newest docs/benchmarks/calibration-*] [out=../docs/benchmarks] [force=1] [resamples=2000]
 *
 * Records an outcome row for every forecast game now final in today's
 * nflverse schedule, with the closing line read after the game (the market
 * reference). Exits when no new final arrived, unless force=1. Then joins
 * forecasts and outcomes at read time and writes a live scorecard per
 * (model, version, decision) with the shared module, its drift baseline
 * taken from the matching backtest scorecard. Live and backtest results
 * are written to separate runs and never pooled.
 */

import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { db } from "../db/client.ts";
import { DEFAULT_SEED } from "../lib/calibration/bootstrap.ts";
import { baseRates, SEGMENT_ORDER } from "../lib/calibration/game-rows.ts";
import { joinLive } from "../lib/calibration/live.ts";
import {
  gamesAwaitingOutcome,
  readForecasts,
  readOutcomes,
  recordOutcomes,
} from "../lib/calibration/live-store.ts";
import { latestRun, writeRun } from "../lib/calibration/run-writer.ts";
import { MIN_GAMES_FOR_VERDICT } from "../lib/calibration/verdict.ts";
import { excludedMd, LIVE_LABEL } from "../lib/calibration/live-md.ts";
import { buildScorecard } from "../lib/calibration/scorecard.ts";
import type { Scorecard } from "../lib/calibration/scorecard-types.ts";
import { FIRST } from "../lib/models/model-series.ts";
import { closingMarket } from "../lib/models/closing-market.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { arg } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const root = resolve(arg("out", "../docs/benchmarks"));
  const resamples = Number(arg("resamples", "2000"));
  const csv = await freshSchedule(dir);
  const seasons = Array.from({ length: seasonOf(new Date()) - FIRST + 1 }, (_, i) => FIRST + i);
  const schedule = parseCanonicalGames(csv, new Set(seasons));
  const closing = closingMarket(csv);
  const awaiting = new Set(await gamesAwaitingOutcome(db));
  const finals = schedule.filter(
    (g) => awaiting.has(g.gameId) && g.homeScore !== null && g.awayScore !== null,
  );
  const added = await recordOutcomes(
    db,
    finals.map((g) => {
      const h = g.homeScore as number;
      const a = g.awayScore as number;
      return {
        gameId: g.gameId,
        season: g.season,
        kickoffMs: g.kickoffMs,
        homeScore: h,
        awayScore: a,
        homeWon: h === a ? null : h > a ? 1 : 0,
        closingHomeProb: closing.get(g.gameId) ?? null,
      };
    }),
  );
  console.log(
    `${String(awaiting.size)} forecast games awaited an outcome; ${String(added)} now final and recorded`,
  );
  if (added === 0 && arg("force", "0") !== "1") return;
  const base = baseRates(
    schedule.map((g) => ({
      season: g.season,
      y:
        g.homeScore === null || g.awayScore === null || g.homeScore === g.awayScore
          ? null
          : g.homeScore > g.awayScore
            ? 1
            : 0,
    })),
    FIRST,
  );
  const groups = joinLive(await readForecasts(db), await readOutcomes(db), base);
  const backtestPath = arg(
    "backtest",
    latestRun(resolve("../docs/benchmarks"), "calibration-") ?? "",
  );
  const backtestRun = backtestPath ? basename(dirname(backtestPath)) : null;
  const backtest: Scorecard[] = backtestPath
    ? (JSON.parse(readFileSync(backtestPath, "utf8")) as { scorecards: Scorecard[] }).scorecards
    : [];
  const cards = groups
    .filter((g) => g.rows.length > 0)
    .map((g) => {
      const decision = LIVE_LABEL[g.decision];
      const ref = backtest.find(
        (c) => c.meta.forecaster === g.model && c.meta.decision === decision,
      );
      const meta = {
        forecaster: g.model,
        version: g.modelVersion,
        kind: "live",
        decision,
        source: "live" as const,
        seasons: [...new Set(g.rows.map((r) => r.season))].sort(),
        market: "closing line (nflverse, no vig, read after the game)",
      };
      return buildScorecard(meta, g.rows, {
        seed: DEFAULT_SEED,
        resamples,
        segmentOrder: SEGMENT_ORDER,
        ...(ref ? { baseline: ref.rolling.drift.baseline } : {}),
      });
    });
  const written = writeRun(
    root,
    {
      prefix: "live-calibration",
      title: "Live calibration scorecards",
      intro: `Live forecasts only, recorded before kickoff and scored on final results; never pooled with a backtest. Drift baselines from ${backtestRun ?? "no backtest run (own windows)"}. A live verdict needs ${String(MIN_GAMES_FOR_VERDICT)} scored games.`,
      extraSections: [excludedMd(groups)],
      provenance: {
        source: "live",
        backtest: backtestRun,
        forecasts: groups.reduce((s, g) => s + g.rows.length, 0),
      },
      seed: DEFAULT_SEED,
      resamples,
    },
    cards,
  );
  console.log(`written: ${written}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
