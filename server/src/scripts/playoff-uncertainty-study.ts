/**
 * EXP-041 — rating uncertainty in the NFL playoff simulation
 * (docs/experiments/exp-041-rating-uncertainty-preregistration.md).
 *
 *   npm run playoff-uncertainty:study -w @mantua/server -- --stage 1 --out <dir>
 *   npm run playoff-uncertainty:study -w @mantua/server -- --stage 2 --out <dir>
 *
 * Stage 1 chooses sigma on the committed 2020–2025 fixture. Stage 2 runs
 * the one confirmatory test on the sealed 2011–2019 seasons, and refuses
 * until sigma is frozen in the code and the test fixture is pinned by
 * hash. No database, no network. Both refuse unless the pre-registration
 * is on origin/main.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertUse } from "../lib/data-sources/registry.ts";
import { errorText } from "../lib/error-text.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import type { ScheduleRow } from "../lib/season/playoff-sim-input.ts";
import {
  analyseTest,
  buildTest,
  FROZEN_SIGMA,
  REGISTERED,
  sigmaGrid,
} from "../lib/season/playoff-uncertainty-study.ts";

const PREREG = "docs/experiments/exp-041-rating-uncertainty-preregistration.md";
const ROOT = join(import.meta.dirname, "../../..");
const DEV_FIXTURE = "server/src/lib/season/fixtures/nfl-regular-season-games-2020-2025.csv";
const DEV_SHA256 = "793ba265a4a1c2810f7cb7ed23cdb4d3bad5e6f8c3feb232eb96e09e5b9baac7";
/** Added, with its hash, after sigma was frozen on main (Amendment 2). */
const TEST_FIXTURE = "server/src/lib/season/fixtures/nfl-games-2010-2019.csv";
const TEST_SHA256: string | null =
  "f5841f354602bf76e0cd200aa0d2eb7dcba83679e69f281a7f9445f7347a7d99";
/** nflverse code → Mantua team key, where they differ (moved franchises included). */
const KEY: Readonly<Record<string, string>> = { JAX: "JAC", STL: "LA", SD: "LAC", OAK: "LV" };

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", cwd: ROOT }).trim();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface Games {
  regular: Map<number, ScheduleRow[]>;
  /** Teams that played a postseason game, by season. */
  playoffTeams: Map<number, Set<string>>;
  rows: number;
}

/** A games file; rows without a `game_type` column are regular season. */
function readGames(path: string): Games {
  const [head, ...lines] = readFileSync(join(ROOT, path), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  const out: Games = { regular: new Map(), playoffTeams: new Map(), rows: lines.length };
  for (const line of lines) {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    const g = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    const season = Number(g["season"]);
    const home = `nfl:${KEY[g["home_team"]] ?? g["home_team"]}`;
    const away = `nfl:${KEY[g["away_team"]] ?? g["away_team"]}`;
    if ((g["game_type"] ?? "REG") !== "REG") {
      const set = out.playoffTeams.get(season) ?? new Set<string>();
      set.add(home).add(away);
      out.playoffTeams.set(season, set);
      continue;
    }
    const row: ScheduleRow = {
      gameId: g["game_id"],
      season,
      week: Number(g["week"]),
      seasonType: "REG",
      homeTeamKey: home,
      awayTeamKey: away,
      kickoffMs: Date.parse(`${g["gameday"]}T18:00:00Z`),
      neutral: g["location"] === "Neutral",
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    };
    const list = out.regular.get(season);
    if (list) list.push(row);
    else out.regular.set(season, [row]);
  }
  return out;
}

function pinned(path: string, sha256: string): void {
  const sha = createHash("sha256")
    .update(readFileSync(join(ROOT, path)))
    .digest("hex");
  if (sha !== sha256) throw new Error(`${path} is not the registered file (sha256 ${sha})`);
}

function main(): void {
  const stage = arg("stage");
  if (stage !== "1" && stage !== "2") throw new Error("--stage 1 or --stage 2");
  const out = arg("out") ?? join(ROOT, "docs/experiments/exp-041-artifacts");
  const prereg = git("log", "-1", "--format=%H %ct", "origin/main", "--", PREREG);
  if (!prereg) throw new Error(`${PREREG} is not on origin/main; refusing to run`);
  const [preregSha, preregCt] = prereg.split(" ");
  const runMs = Date.now();
  const timing = preregistered({ name: "EXP-041", commitMs: Number(preregCt) * 1000 }, [
    { runId: `exp-041-stage-${stage}`, createdMs: runMs },
  ]);
  if (!timing.pass) throw new Error("run is not after the pre-registration commit");
  assertUse("nflverse", "model_training");

  const subject = [
    "server/src/lib/season/playoff-sim.ts",
    "server/src/lib/season/playoff-sim-input.ts",
    "server/src/lib/season/nfl-tiebreak.ts",
    "server/src/lib/forecast/elo.ts",
    "server/src/lib/season/playoff-odds-study.ts",
    "server/src/lib/season/playoff-uncertainty-study.ts",
    "server/src/scripts/playoff-uncertainty-study.ts",
  ].map((path) => ({ path, lastCommit: git("log", "-1", "--format=%H", "HEAD", "--", path) }));
  const header = {
    experiment: "EXP-041",
    stage: Number(stage),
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
    registered: REGISTERED,
  };
  mkdirSync(out, { recursive: true });

  if (stage === "1") {
    if (existsSync(join(ROOT, TEST_FIXTURE)))
      throw new Error("the test fixture is already in the repository; Stage 1 must come first");
    pinned(DEV_FIXTURE, DEV_SHA256);
    const games = readGames(DEV_FIXTURE);
    const grid = sigmaGrid(games.regular);
    const file = join(out, "exp-041-stage1-grid.json");
    const result = {
      ...header,
      data: { fixture: DEV_FIXTURE, sha256: DEV_SHA256, games: games.rows },
      grid,
    };
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify({ file, run: result.run, grid }, null, 2));
    return;
  }

  if (FROZEN_SIGMA === null) throw new Error("sigma is not frozen; Stage 1 comes first");
  if (FROZEN_SIGMA === 0) throw new Error("Stage 1 chose sigma 0: the experiment stopped there");
  if (TEST_SHA256 === null) throw new Error("the test fixture is not pinned");
  pinned(TEST_FIXTURE, TEST_SHA256);
  const games = readGames(TEST_FIXTURE);
  const built = buildTest(games.regular, games.playoffTeams, FROZEN_SIGMA);
  const analysis = analyseTest(built.forecasts);
  const file = join(out, "exp-041-result.json");
  const result = {
    ...header,
    data: { fixture: TEST_FIXTURE, sha256: TEST_SHA256, games: games.rows },
    sigma: FROZEN_SIGMA,
    engine: built.engine,
    runs: built.runs,
    analysis,
    forecasts: built.forecasts,
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ file, run: result.run, engine: built.engine, analysis }, null, 2));
}

try {
  main();
  process.exit(0);
} catch (err: unknown) {
  console.error(errorText(err));
  process.exit(1);
}
