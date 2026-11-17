/**
 * Task 004 — the core-adjustments evaluation, both decision times.
 *
 *   npm run adjust:run -w @mantua/server -- [data=<nflverse cache dir>] [out=../docs/benchmarks]
 *
 * Loads nflverse (cached), the 2025 market consensus from the Task 001
 * tables, runs the report-time (kickoff − 24 h) and inactives-time
 * (kickoff − 1 h) evaluations, and writes report.md and run.json.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { DEFAULT_SEED } from "../lib/benchmark/significance.ts";
import { bandsTable, keepTable, marketTable, versionsTable } from "../lib/adjust/adj-report.ts";
import {
  choicesTable,
  coefficientsLine,
  probsLine,
  segmentsTable,
  stageSlopes,
} from "../lib/adjust/adj-report-extra.ts";
import { MARKET_SEASON, runMode, type ModeResult } from "../lib/adjust/adj-run.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { arg } from "./odds-shared.ts";
import { loadAdjustData } from "./adjust-data.ts";

const TITLES = {
  report: "Report time — kickoff − 24 h (after the final injury report)",
  inactives: "Inactives time — kickoff − 1 h (after inactives and starters)",
};

function section(r: ModeResult, seed: number): string {
  return [
    `## ${TITLES[r.mode]}`,
    ``,
    `${probsLine(r)} Market at the same decision time (T−${String(OFFSET_MS[r.mode] / 3_600_000)} h).`,
    ``,
    `### Choices made on training seasons`,
    ``,
    choicesTable(r),
    ``,
    `v_a4 coefficients fitted on 2016–2024: ${coefficientsLine(r)}.`,
    ``,
    `### Versions, walk-forward 2021–2025 (each season fitted on the seasons before it)`,
    ``,
    versionsTable(r, seed),
    ``,
    `### Versions against the market, held-out ${String(MARKET_SEASON)}`,
    ``,
    marketTable(r),
    ``,
    bandsTable(r),
    ``,
    `### Ablation (full model v_a4 minus one component) and the keep rule`,
    ``,
    keepTable(r),
    ``,
    `v_adjustments = ${r.adjustments.components.join(" + ")}.`,
    ``,
    `### Segments (walk-forward 2021–2025)`,
    ``,
    segmentsTable(r, seed),
    ``,
    `### Team strength: calibration slope by season stage`,
    ``,
    stageSlopes(r, seed),
    ``,
  ].join("\n");
}

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const { ctx, coverage } = await loadAdjustData(dir);
  const ids = ctx.games.filter((g) => g.season === MARKET_SEASON).map((g) => g.gameId);
  const { loader, data, version } = await loadConsensus(db, ids);
  const results: ModeResult[] = [];
  for (const mode of ["report", "inactives"] as const) {
    const market = new MarketConsensusForecaster(
      loader,
      { kind: "offset", hoursBefore: OFFSET_MS[mode] / 3_600_000 },
      version,
    );
    results.push(await runMode(ctx, mode, market, DEFAULT_SEED));
    console.log(`${mode}: done`);
  }
  const now = new Date();
  const runId = `adjustments-${now.toISOString().slice(0, 10)}-${String(data.consensusRows)}`;
  const cov = [
    "| Season | Injury rows (Out/Doubtful/Questionable) | Timestamped | QB game rows | Players with snaps |",
    "| --- | --- | --- | --- | --- |",
    ...coverage.map(
      (c) =>
        `| ${String(c.season)} | ${String(c.injuryRows)} | ${String(c.timestamped)} | ${String(c.qbGames)} | ${String(c.snapPlayers)} |`,
    ),
  ].join("\n");
  const md = [
    `# Core model adjustments (run ${runId})`,
    ``,
    `${now.toISOString()}. Seed ${String(DEFAULT_SEED)}. Market: ${String(data.consensusRows)} consensus rows. Rules D-153; Task 004.`,
    ``,
    `## Data coverage (nflverse)`,
    ``,
    cov,
    ``,
    ...results.map((r) => section(r, DEFAULT_SEED)),
  ].join("\n");
  const out = join(resolve(arg("out", "../docs/benchmarks")), runId);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ runId, createdAt: now.toISOString(), seed: DEFAULT_SEED, data, coverage, modes: results.map((r) => ({ mode: r.mode, probs: r.probs, keep: r.keep.map((k) => ({ component: k.component, keep: k.keep, delta: k.delta })), adjustments: r.adjustments, folds: r.folds.map((x) => ({ test: x.fold.test, train: x.fold.train, elo: x.elo, fits: [...x.fits.values()].map((ft) => ({ name: ft.spec.name, columns: ft.columns, beta: ft.beta, lambda: ft.lambda, hfa: ft.hfa })) })) })) }, null, 2)}\n`,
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
