/**
 * Task 006 — record every registered model's forecast for games whose
 * decision time has come, before kickoff (run hourly).
 *
 *   npm run calibration:record-live -w @mantua/server -- [data=<nflverse cache dir>] [season=<year>] [dry=1 [now=<ISO time>]]
 *
 * Fetches today's schedule first and exits at once when no game is inside
 * a decision window (kickoff − 24 h or − 1 h, up to kickoff). Otherwise it
 * clears the season's cached files, reloads them, runs the backtested
 * walk-forward code with the current season as the test season (fitted on
 * every season before it) for the Task 004–005 models, and the frozen Task
 * 003 registry versions as registered, and writes one row per (model,
 * version, game, decision), plus the frozen Task 008 synthesis on the
 * decision-time consensus. The database stamps the time and refuses
 * anything at or after kickoff; rows already recorded are left as they are.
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
import { buildModelSeries, FIRST } from "../lib/models/model-series.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { forecasterForVersion } from "../lib/benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import { familyHash, frozenVersion } from "../lib/vault/freeze.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { clearSeason, freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";
import { recordSynthesis } from "./synthesis-live.ts";

/** Task 003's frozen split: weights 2020–2022, calibrators 2023–2024. */
const TASK_003_SPLIT = declareThreeWaySplit([2020, 2021, 2022], [2023, 2024], [2025]);

const SRC = resolve(import.meta.dirname, "..");
const HASH = { models: familyHash("task-004-005", SRC), task003: familyHash("task-003", SRC) };

/**
 * The frozen version recorded with each forecast (Task 007): registry
 * version plus the hash of the code it ran on. A code change gives a new
 * version, so its prospective record starts afresh and the old one is kept.
 */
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
  const rows: LiveForecastRow[] = [];
  for (const mode of [...new Set(due.map((d) => d.decision))] as LiveDecision[]) {
    if (OFFSET_MS[mode] !== DECISION_OFFSET_MS[mode])
      throw new Error(`decision ${mode}: offsets disagree`);
    const { series } = await buildModelSeries(
      ctx,
      { eff: { linesBySeason, kickoffOf: ctx.kickoffOf }, teamStats, closing },
      mode,
      [season],
    );
    const offset = DECISION_OFFSET_MS[mode];
    const push = (model: string, modelVersion: string, d: (typeof due)[number], p: number) =>
      rows.push({
        model,
        modelVersion,
        gameId: d.gameId,
        season,
        decision: mode,
        pHomeWin: p,
        kickoffMs: d.kickoffMs,
        inputs: {
          gitSha: process.env.GITHUB_SHA ?? null,
          schedulePulledAt: pulledAt,
          trainSeasons: [FIRST, season - 1],
          nominalDecisionAt: new Date(d.kickoffMs - offset).toISOString(),
        },
      });
    const versions = await Promise.all(
      Object.values(MODEL_VERSIONS).map(async (v) => ({
        v,
        f: await forecasterForVersion(v, ctx.games, TASK_003_SPLIT, {
          kind: "offset",
          hoursBefore: offset / 3_600_000,
        }),
      })),
    );
    for (const d of due.filter((x) => x.decision === mode)) {
      for (const s of series) {
        const p = s.predictions.get(d.gameId);
        if (p !== undefined) push(s.name, versionOf(s.name), d, p);
      }
      for (const { v, f } of versions) {
        const p = await f.predict(d.gameId, d.kickoffMs - offset);
        if (p) push(v.name, frozenVersion("task-003", HASH.task003), d, p.pHomeWin);
      }
    }
  }
  const syn = await recordSynthesis(db, rows, dry ? nowMs : Date.now());
  rows.push(...syn.rows);
  const { keep, refused } = beforeKickoff(rows, dry ? nowMs : Date.now());
  console.log(
    `${String(due.length)} due (game, decision) pairs; ${String(rows.length)} forecasts (${String(syn.rows.length)} synthesis, ${String(syn.noMarket)} without a market); ${String(refused)} refused before writing (kickoff passed, or p not a probability)`,
  );
  if (dry) {
    for (const r of keep)
      console.log(
        `${r.decision} ${r.gameId} ${r.model}@${r.modelVersion} ${r.pHomeWin.toFixed(4)}`,
      );
    return;
  }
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
