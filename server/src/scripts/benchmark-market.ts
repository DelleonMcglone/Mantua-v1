/**
 * Task 002 (D-153) — the benchmark run.
 *
 *   npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024 [decision=1h|closing] [models=legacy,elo] [out=docs/benchmarks]
 *
 * Schedule and results from nflverse for every declared season; consensus
 * rows from the Task 001 tables for the test seasons; the models from
 * their adapters. Writes `docs/benchmarks/<runId>/` (run.json, report.md,
 * SVGs) and prints the verdicts.
 */

import { resolve } from "node:path";
import { db } from "../db/client.ts";
import { reliabilitySvg, sharpnessSvg } from "../lib/benchmark/charts.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { fromCanonical, type Forecaster } from "../lib/benchmark/forecaster.ts";
import type { Decision } from "../lib/benchmark/harness.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { EloForecaster, LegacyEstimatorForecaster } from "../lib/benchmark/model-adapters.ts";
import { declareSplit } from "../lib/benchmark/oos.ts";
import { renderEvaluation, renderReport } from "../lib/benchmark/report.ts";
import { buildArtifact, writeRun } from "../lib/benchmark/run-artifact.ts";
import { evaluateModel, type ModelEvaluation } from "../lib/benchmark/run.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";

async function main(): Promise<void> {
  const test = seasonRange(arg("test", "2025"));
  const train = seasonRange(arg("train", "2020-2024"));
  const split = declareSplit(train, test);
  const decisionArg = arg("decision", "1h");
  const decision: Decision =
    decisionArg === "closing"
      ? { kind: "closing" }
      : { kind: "offset", hoursBefore: Number(decisionArg.replace(/h$/, "")) };
  const schedule = await fetchSchedule([...train, ...test]);
  const games = schedule.map(fromCanonical);
  const testIds = games.filter((g) => test.includes(g.season)).map((g) => g.gameId);
  const { loader, data, version } = await loadConsensus(db, testIds);
  const market = new MarketConsensusForecaster(
    loader,
    decision.kind === "closing"
      ? { kind: "closing" }
      : { kind: "offset", hoursBefore: decision.hoursBefore },
    version,
  );
  const wanted = arg("models", "legacy,elo").split(",");
  const models: Forecaster[] = [];
  if (wanted.includes("legacy")) models.push(new LegacyEstimatorForecaster(games));
  if (wanted.includes("elo")) models.push(new EloForecaster(games, train));
  const evaluations: ModelEvaluation[] = [];
  const svgs: Record<string, string> = {};
  const sections: string[] = [];
  for (const model of models) {
    const e = await evaluateModel(games, model, market, { decision, split });
    evaluations.push(e);
    const labels = {
      model: model.source,
      market:
        decision.kind === "closing"
          ? "market (closing)"
          : `market (T−${String(decision.hoursBefore)} h)`,
    };
    const rel = `reliability-${model.source}.svg`;
    const sh = `sharpness-${model.source}.svg`;
    svgs[rel] = reliabilitySvg(e.calibration.model.table, e.calibration.market.table, labels);
    svgs[sh] = sharpnessSvg(
      e.calibration.model.sharpness.histogram,
      e.calibration.market.sharpness.histogram,
      labels,
    );
    sections.push(renderEvaluation(e, { reliability: rel, sharpness: sh }));
    console.log(`${model.source}: n=${String(e.n)} verdict=${e.significance.verdict}`);
  }
  const now = new Date();
  const artifact = buildArtifact(now, evaluations, data);
  const intro = `Run \`${artifact.runId}\` on ${now.toISOString()}. Train seasons ${train.join(", ")}; test seasons ${test.join(", ")}. Market data: ${String(data.consensusRows)} consensus rows from ${data.provider} (latest snapshot ${data.latestAsOf ?? "—"}, ${String(data.fetches)} fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.`;
  const md = renderReport("Market consensus benchmark", intro, sections);
  const dir = writeRun(resolve(arg("out", "../docs/benchmarks")), artifact, md, svgs);
  console.log(`written: ${dir}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
