/**
 * Task 003 (D-155) — the favourite-bias benchmark: every registry version
 * against the market on the held-out season, with the three-way split the
 * brief requires (train / calibration / test), season stability, the
 * disagreement distribution and the promotion verdicts.
 *
 *   npm run benchmark:favourites -w @mantua/server -- train=2020-2022 cal=2023-2024 test=2025 [out=docs/benchmarks]
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { evaluateVersions } from "../lib/benchmark/favourites-eval.ts";
import {
  renderBias,
  renderComparison,
  renderDisagreement,
  renderPromotion,
  renderStability,
} from "../lib/benchmark/favourites-report.ts";
import { stabilityBySeason } from "../lib/benchmark/favourites-stability.ts";
import { fromCanonical } from "../lib/benchmark/forecaster.ts";
import type { Decision } from "../lib/benchmark/harness.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { DEFAULT_SEED } from "../lib/calibration/bootstrap.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

async function main(): Promise<void> {
  const train = seasonRange(arg("train", "2020-2022"));
  const cal = seasonRange(arg("cal", "2023-2024"));
  const test = seasonRange(arg("test", "2025"));
  const split = declareThreeWaySplit(train, cal, test);
  const decision: Decision = { kind: "offset", hoursBefore: 1 };
  const games = (await fetchSchedule([...train, ...cal, ...test])).map(fromCanonical);
  const testIds = games.filter((g) => test.includes(g.season)).map((g) => g.gameId);
  const { loader, data, version } = await loadConsensus(db, testIds);
  const market = new MarketConsensusForecaster(loader, { kind: "offset", hoursBefore: 1 }, version);
  const versions = Object.values(MODEL_VERSIONS);
  const results = await evaluateVersions(versions, games, market, split, decision, DEFAULT_SEED);
  const stabilitySeasons = [...cal, ...test].filter((s) => s >= Math.min(...train) + 3);
  const stability = await stabilityBySeason(versions, games, stabilitySeasons, decision);
  const now = new Date();
  const runId = `favourites-${now.toISOString().slice(0, 10)}-${String(data.consensusRows)}`;
  const md = [
    `# Favourite under-valuation: v_current vs candidates (run ${runId})`,
    ``,
    `${now.toISOString()}. Split: train ${train.join(", ")} (weights), calibration ${cal.join(", ")} (post-hoc calibrators), test ${test.join(", ")} (market benchmark). Decision time kickoff − 1 h. Market: ${String(data.consensusRows)} consensus rows (${data.provider}). Seed ${String(DEFAULT_SEED)}. Rules D-153.`,
    ``,
    `## 1. Baseline bias, v_current`,
    ``,
    renderBias(results[0]),
    ``,
    `## 2. Before and after`,
    ``,
    renderComparison(results),
    ``,
    ...results
      .slice(1)
      .flatMap((r) => [
        `### Bands, ${r.version.name} (${r.forecasterVersion})`,
        ``,
        renderBias(r),
        ``,
      ]),
    `## 3. Season stability (results only; calibrators refitted on the two seasons before each)`,
    ``,
    renderStability(stability),
    ``,
    `## 4. Disagreement with the market`,
    ``,
    renderDisagreement(results),
    ``,
    `## 5. Promotion rule`,
    ``,
    renderPromotion(results),
    ``,
  ].join("\n");
  const dir = join(resolve(arg("out", "../docs/benchmarks")), runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "report.md"), md);
  writeFileSync(
    join(dir, "run.json"),
    `${JSON.stringify({ runId, createdAt: now.toISOString(), split, decision, seed: DEFAULT_SEED, data, results: results.map(({ evaluation, ...rest }) => ({ ...rest, evaluation: { ...evaluation, games: undefined } })), stability }, null, 2)}\n`,
  );
  console.log(md);
  console.log(`written: ${dir}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
