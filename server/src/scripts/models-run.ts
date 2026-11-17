/**
 * Task 005 — independent and specialist models, both decision times.
 *
 *   npm run models:run -w @mantua/server -- [data=<nflverse cache dir>] [out=../docs/benchmarks]
 *
 * Loads the Task 004 inputs plus play-by-play and weekly team stats
 * (nflverse, cached), the closing-line market proxy, and the 2025
 * consensus from the Task 001 tables; writes report.md and run.json (with
 * the model registry and every fold's fitted configuration).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { DEFAULT_SEED } from "../lib/benchmark/significance.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import {
  choicesTable,
  marketTable,
  matrixTable,
  rankingTable,
  redundantLine,
} from "../lib/models/model-report.ts";
import { runModels, type ModelsResult } from "../lib/models/model-run.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

function section(r: ModelsResult): string {
  const title =
    r.mode === "report" ? "Report time — kickoff − 24 h" : "Inactives time — kickoff − 1 h";
  return [
    `## ${title}`,
    ``,
    `### Ranking (walk-forward 2021–2025; market = closing line; specialists on the games where they spoke)`,
    ``,
    rankingTable(r),
    ``,
    `### Against the 2025 consensus at the same decision time`,
    ``,
    marketTable(r),
    ``,
    `### Error correlation (residuals p − y)`,
    ``,
    matrixTable(r.errors),
    ``,
    `### Disagreement-with-the-market correlation (log-odds minus the closing line)`,
    ``,
    matrixTable(r.disagreements),
    ``,
    `Redundant pairs (disagreement correlation ≥ 0.9): ${redundantLine(r.disagreements)}.`,
    ``,
    `### Choices made on training seasons`,
    ``,
    choicesTable(r),
    ``,
  ].join("\n");
}

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const { ctx, linesBySeason, teamStats, closing } = await loadModelData(dir);
  const ids = ctx.games.filter((g) => g.season === 2025).map((g) => g.gameId);
  const { loader, data, version } = await loadConsensus(db, ids);
  const results: ModelsResult[] = [];
  for (const mode of ["report", "inactives"] as const) {
    const market = new MarketConsensusForecaster(
      loader,
      { kind: "offset", hoursBefore: OFFSET_MS[mode] / 3_600_000 },
      version,
    );
    results.push(
      await runModels(
        ctx,
        { eff: { linesBySeason, kickoffOf: ctx.kickoffOf }, teamStats, closing },
        mode,
        market,
        DEFAULT_SEED,
      ),
    );
    console.log(`${mode}: done`);
  }
  const now = new Date();
  const runId = `models-${now.toISOString().slice(0, 10)}-${String(data.consensusRows)}`;
  const md = [
    `# Independent and specialist models (run ${runId})`,
    ``,
    `${now.toISOString()}. Seed ${String(DEFAULT_SEED)}. Walk-forward 2018–2025 from 2016; information test fitted from 2018. Market proxy: nflverse closing line (no vig); 2025 confirmation against the Task 001 consensus (${String(data.consensusRows)} rows). Nothing is combined or weighted.`,
    ``,
    ...results.map(section),
  ].join("\n");
  const out = join(resolve(arg("out", "../docs/benchmarks")), runId);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ runId, createdAt: now.toISOString(), seed: DEFAULT_SEED, data, registry: REGISTRY, modes: results.map((r) => ({ mode: r.mode, results: r.results, errors: r.errors, disagreements: r.disagreements, indepFolds: r.indepFolds, specialists: r.specialists })) }, null, 2)}\n`,
  );
  console.log(md);
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
