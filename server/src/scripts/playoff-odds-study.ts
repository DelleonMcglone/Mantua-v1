/**
 * EXP-040 — run the pre-registered accuracy test of the simulated NFL
 * playoff odds (docs/experiments/exp-040-playoff-odds-preregistration.md).
 *
 * Reads only the committed 2020–2025 game fixture: no database, no
 * network. Refuses to run unless the pre-registration is on origin/main.
 *
 *   npm run playoff-odds:study -w @mantua/server -- --out <dir>
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertUse } from "../lib/data-sources/registry.ts";
import { errorText } from "../lib/error-text.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import { DEFAULT_ELO } from "../lib/forecast/elo.ts";
import {
  ALPHA,
  analyse,
  BANDS,
  buildForecasts,
  CLIP,
  MAX_FAILED_FIT_SHARE,
  CHECKPOINT_WEEKS,
  MAX_CALIBRATION_ERROR,
  MIN_SEASONS_SAME_SIGN,
  PRACTICAL_BRIER,
  SCORED_SEASONS,
  STUDY_RESAMPLES,
  STUDY_SEED,
  STUDY_SIMS,
} from "../lib/season/playoff-odds-study.ts";
import type { ScheduleRow } from "../lib/season/playoff-sim-input.ts";

const PREREG = "docs/experiments/exp-040-playoff-odds-preregistration.md";
const ROOT = join(import.meta.dirname, "../../..");
const FIXTURE = "server/src/lib/season/fixtures/nfl-regular-season-games-2020-2025.csv";
/** The fixture as committed in #526; the run refuses any other bytes. */
const FIXTURE_SHA256 = "793ba265a4a1c2810f7cb7ed23cdb4d3bad5e6f8c3feb232eb96e09e5b9baac7";
/** nflverse code → Mantua team key, where they differ. */
const KEY: Readonly<Record<string, string>> = { JAX: "JAC" };

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", cwd: ROOT }).trim();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readSeasons(): Map<number, ScheduleRow[]> {
  const [head, ...lines] = readFileSync(join(ROOT, FIXTURE), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  const out = new Map<number, ScheduleRow[]>();
  for (const line of lines) {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    const g = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    const season = Number(g["season"]);
    const row: ScheduleRow = {
      gameId: g["game_id"],
      season,
      week: Number(g["week"]),
      seasonType: "REG",
      homeTeamKey: `nfl:${KEY[g["home_team"]] ?? g["home_team"]}`,
      awayTeamKey: `nfl:${KEY[g["away_team"]] ?? g["away_team"]}`,
      kickoffMs: Date.parse(`${g["gameday"]}T18:00:00Z`),
      neutral: g["location"] === "Neutral",
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    };
    const list = out.get(season);
    if (list) list.push(row);
    else out.set(season, [row]);
  }
  return out;
}

function main(): void {
  const out = arg("out") ?? join(ROOT, "docs/experiments/exp-040-artifacts");
  const prereg = git("log", "-1", "--format=%H %ct", "origin/main", "--", PREREG);
  if (!prereg) throw new Error(`${PREREG} is not on origin/main; refusing to run`);
  const [preregSha, preregCt] = prereg.split(" ");
  const runMs = Date.now();
  const timing = preregistered({ name: "EXP-040", commitMs: Number(preregCt) * 1000 }, [
    { runId: "exp-040-run", createdMs: runMs },
  ]);
  if (!timing.pass) throw new Error("run is not after the pre-registration commit");
  assertUse("nflverse", "model_training");
  const sha = createHash("sha256")
    .update(readFileSync(join(ROOT, FIXTURE)))
    .digest("hex");
  if (sha !== FIXTURE_SHA256)
    throw new Error(`${FIXTURE} is not the registered file (sha256 ${sha})`);

  const seasons = readSeasons();
  const built = buildForecasts(seasons);
  const analysis = analyse(built.forecasts);
  const subject = [
    "server/src/lib/season/playoff-sim.ts",
    "server/src/lib/season/playoff-sim-input.ts",
    "server/src/lib/season/nfl-tiebreak.ts",
    "server/src/lib/forecast/elo.ts",
    "server/src/lib/season/playoff-odds-study.ts",
    "server/src/scripts/playoff-odds-study.ts",
  ].map((path) => ({ path, lastCommit: git("log", "-1", "--format=%H", "HEAD", "--", path) }));
  const result = {
    experiment: "EXP-040",
    preregistration: {
      path: PREREG,
      commit: preregSha,
      committedAt: new Date(Number(preregCt) * 1000).toISOString(),
    },
    run: {
      at: new Date(runMs).toISOString(),
      commit: git("rev-parse", "HEAD"),
      dirty: git("status", "--porcelain", "--", "server/src").length > 0,
      timing,
      subject,
    },
    config: {
      fixture: FIXTURE,
      fixtureSha256: FIXTURE_SHA256,
      fixtureGames: [...seasons.values()].reduce((n, rows) => n + rows.length, 0),
      simulationSeeds: "seed + season * 100 + week, the same for both models",
      calibrationFit:
        "logisticFit in playoff-odds-study.ts: Newton with step halving from (0, 1), at most 200 iterations, null if singular, |slope| > 50 or not converged",
      clip: CLIP,
      maxFailedFitShare: MAX_FAILED_FIT_SHARE,
      seasons: SCORED_SEASONS,
      weeks: CHECKPOINT_WEEKS,
      sims: STUDY_SIMS,
      seed: STUDY_SEED,
      resamples: STUDY_RESAMPLES,
      alpha: ALPHA,
      practicalBrier: PRACTICAL_BRIER,
      minSeasonsSameSign: MIN_SEASONS_SAME_SIGN,
      maxCalibrationError: MAX_CALIBRATION_ERROR,
      bands: BANDS,
      elo: DEFAULT_ELO,
    },
    runs: built.runs,
    analysis,
    forecasts: built.forecasts,
  };
  mkdirSync(out, { recursive: true });
  const file = join(out, "exp-040-result.json");
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ file, run: result.run, analysis }, null, 2));
}

try {
  main();
  process.exit(0);
} catch (err: unknown) {
  console.error(errorText(err));
  process.exit(1);
}
