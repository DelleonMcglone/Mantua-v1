/**
 * Task 006 — record every registered model's forecast for games whose
 * decision time has come, before kickoff (run hourly).
 *
 *   npm run calibration:record-live -w @mantua/server -- [data=<nflverse cache dir>] [season=<year>] [dry=1 [now=<ISO time>]]
 *
 * Exits at once when no game is inside a decision window (kickoff − 24 h or
 * − 1 h). Otherwise it reloads the season's files, runs every model family
 * isolated (live-families.ts: one model's failure cannot stop the others),
 * adds the frozen Task 008 synthesis, stamps the input snapshot id and run
 * id on every row (Task 010), writes the run log and one row per (model,
 * version, game, decision). The database refuses anything at or after
 * kickoff; rows already recorded are left as they are.
 */

import { resolve } from "node:path";
import { db } from "../db/client.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import {
  beforeKickoff,
  DECISION_OFFSET_MS,
  dueDecisions,
  type LiveDecision,
  type LiveForecastRow,
} from "../lib/calibration/live.ts";
import { recordForecasts } from "../lib/calibration/live-store.ts";
import { FIRST } from "../lib/models/model-series.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import { familyHash, frozenVersion } from "../lib/vault/freeze.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { clearSeason, freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";
import { recordSynthesis } from "./synthesis-live.ts";
import { isolate } from "../lib/lifecycle/isolate.ts";
import { recordRuns } from "../lib/lifecycle/store.ts";
import { dirSnapshot } from "./input-snapshot.ts";
import { forecastFamilies, type RunRecord } from "./live-families.ts";
import { synthesisRuns } from "./synthesis-runs.ts";

/** Task 010 — the longest one model family may take in a run. */
const MODEL_TIMEOUT_MS = 10 * 60_000;

/** Task 003's frozen split: weights 2020–2022, calibrators 2023–2024. */
const TASK_003_SPLIT = declareThreeWaySplit([2020, 2021, 2022], [2023, 2024], [2025]);

const SRC = resolve(import.meta.dirname, "..");
const HASH = { models: familyHash("task-004-005", SRC), task003: familyHash("task-003", SRC) };

/** The frozen version recorded with each forecast (Task 007): registry version + code hash. */
export const versionOf = (name: string): string =>
  frozenVersion(
    REGISTRY.find((e) => e.name === name)?.version ??
      (name === "v_adjustments" ? "task-004" : "task-004-elo"),
    HASH.models,
  );

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const season = Number(arg("season", String(seasonOf(new Date()))));
  const dry = arg("dry", "0") === "1";
  // `now` previews a dry run at another time; a real run always uses the clock (and the database stamps it).
  if (arg("now", "") && !dry) throw new Error("now= is only allowed with dry=1");
  const nowMs = dry ? Date.parse(arg("now", new Date().toISOString())) : Date.now();
  const pulledAt = new Date().toISOString();
  const schedule = parseCanonicalGames(await freshSchedule(dir), new Set([season]));
  const due = dueDecisions(
    schedule.filter((g) => g.homeScore === null),
    nowMs,
  );
  if (!due.length) {
    console.log(`nothing due: no ${String(season)} game inside a decision window at ${pulledAt}`);
    return;
  }
  clearSeason(dir, season);
  const { ctx, linesBySeason, teamStats, closing } = await loadModelData(dir, season);
  const snapshot = dirSnapshot(dir);
  const runId = process.env.GITHUB_RUN_ID
    ? `gh-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`
    : `local-${pulledAt}`;
  const rows: LiveForecastRow[] = [];
  const runs: RunRecord[] = [];
  for (const mode of [...new Set(due.map((d) => d.decision))] as LiveDecision[]) {
    if (OFFSET_MS[mode] !== DECISION_OFFSET_MS[mode])
      throw new Error(`decision ${mode}: offsets disagree`);
    const offset = DECISION_OFFSET_MS[mode];
    const out = await forecastFamilies({
      ctx,
      extra: { eff: { linesBySeason, kickoffOf: ctx.kickoffOf }, teamStats, closing },
      season,
      mode,
      due: due.filter((x) => x.decision === mode),
      versionOf,
      task003Version: frozenVersion("task-003", HASH.task003),
      split: TASK_003_SPLIT,
      timeoutMs: MODEL_TIMEOUT_MS,
      // Task 010 — the run and its input snapshot ride on every row
      inputsFor: (d) => ({
        gitSha: process.env.GITHUB_SHA ?? null,
        schedulePulledAt: pulledAt,
        trainSeasons: [FIRST, season - 1],
        nominalDecisionAt: new Date(d.kickoffMs - offset).toISOString(),
        snapshotId: snapshot,
        runId,
      }),
    });
    rows.push(...out.rows);
    runs.push(...out.runs);
  }
  const synRun = await isolate(
    "synthesis",
    () => recordSynthesis(db, rows, dry ? nowMs : Date.now()),
    MODEL_TIMEOUT_MS,
  );
  const syn = synRun.value ?? { rows: [], noMarket: 0 };
  rows.push(...syn.rows);
  runs.push(...synthesisRuns(due, syn, synRun));
  const { keep, refused } = beforeKickoff(rows, dry ? nowMs : Date.now());
  console.log(
    `${String(due.length)} due (game, decision) pairs; ${String(rows.length)} forecasts (${String(syn.rows.length)} synthesis, ${String(syn.noMarket)} without a market); ${String(refused)} refused before writing (kickoff passed, or p not a probability)`,
  );
  if (dry) {
    for (const r of runs)
      console.log(
        `run ${r.decision} ${r.model}: ${r.status} ${String(r.forecasts)}/${String(r.due)} in ${String(r.latencyMs)} ms`,
      );
    for (const r of keep)
      console.log(
        `${r.decision} ${r.gameId} ${r.model}@${r.modelVersion} ${r.pHomeWin.toFixed(4)}`,
      );
    return;
  }
  await recordRuns(
    db,
    runs.map((r) => ({ ...r, runId, snapshotId: snapshot })),
  );
  const res = await recordForecasts(db, keep);
  console.log(
    `recorded ${String(res.inserted)}; already recorded ${String(res.duplicates)}; refused by the database ${String(res.refusedByDatabase)}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
