/**
 * EXP-042 — Elo for the division title and the top seed
 * (docs/experiments/exp-042-division-topseed-preregistration.md).
 *
 *   npm run playoff-division:study -w @mantua/server -- --out <dir>
 *
 * Reads two committed files, both pinned by hash: the 2001–2005 games and
 * nflseedR's final standings for 2002–2005. No database, no network.
 * Refuses to run unless the pre-registration is on origin/main.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertUse } from "../lib/data-sources/registry.ts";
import { errorText } from "../lib/error-text.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import {
  analyseDivision,
  buildDivision,
  D_REGISTERED,
  type ReferenceRank,
} from "../lib/season/playoff-division-study.ts";
import type { ScheduleRow } from "../lib/season/playoff-sim-input.ts";

const PREREG = "docs/experiments/exp-042-division-topseed-preregistration.md";
const ROOT = join(import.meta.dirname, "../../..");
const GAMES = "server/src/lib/season/fixtures/nfl-games-2001-2005.csv";
const GAMES_SHA256: string | null =
  "f9b052f249c9fbb9c2de185b31bb34f355948e736cd4dac43013d6b748f5e86c";
const STANDINGS = "server/src/lib/season/fixtures/nfl-final-standings-2002-2005.nflseedr.csv";
const STANDINGS_SHA256: string | null =
  "0685a33398e29105caff7d28856221ce0991721fe2cb6890c96ac8d2f1cc05f1";
/** nflverse code → Mantua team key, where they differ (moved franchises included). */
const KEY: Readonly<Record<string, string>> = { JAX: "JAC", STL: "LA", SD: "LAC", OAK: "LV" };
const key = (code: string) => `nfl:${KEY[code] ?? code}`;

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", cwd: ROOT }).trim();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function table(path: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(ROOT, path), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  return lines.map((line) => {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

function pinned(path: string, sha256: string | null): string {
  if (sha256 === null) throw new Error(`${path} is not pinned`);
  const sha = createHash("sha256")
    .update(readFileSync(join(ROOT, path)))
    .digest("hex");
  if (sha !== sha256) throw new Error(`${path} is not the registered file (sha256 ${sha})`);
  return sha;
}

function main(): void {
  const out = arg("out") ?? join(ROOT, "docs/experiments/exp-042-artifacts");
  const prereg = git("log", "-1", "--format=%H %ct", "origin/main", "--", PREREG);
  if (!prereg) throw new Error(`${PREREG} is not on origin/main; refusing to run`);
  const [preregSha, preregCt] = prereg.split(" ");
  const runMs = Date.now();
  const timing = preregistered({ name: "EXP-042", commitMs: Number(preregCt) * 1000 }, [
    { runId: "exp-042-run", createdMs: runMs },
  ]);
  if (!timing.pass) throw new Error("run is not after the pre-registration commit");
  assertUse("nflverse", "model_training");
  const gamesSha = pinned(GAMES, GAMES_SHA256);
  const standingsSha = pinned(STANDINGS, STANDINGS_SHA256);

  const regular = new Map<number, ScheduleRow[]>();
  const playoffTeams = new Map<number, Set<string>>();
  const gameRows = table(GAMES);
  for (const g of gameRows) {
    const season = Number(g["season"]);
    const home = key(g["home_team"]);
    const away = key(g["away_team"]);
    if (g["game_type"] !== "REG") {
      const set = playoffTeams.get(season) ?? new Set<string>();
      set.add(home).add(away);
      playoffTeams.set(season, set);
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
    const list = regular.get(season);
    if (list) list.push(row);
    else regular.set(season, [row]);
  }
  const reference = new Map<number, Map<string, ReferenceRank>>();
  for (const s of table(STANDINGS)) {
    const season = Number(s["season"]);
    const ranks = reference.get(season) ?? new Map<string, ReferenceRank>();
    ranks.set(key(s["team"]), {
      divisionRank: Number(s["div_rank"]),
      conferenceRank: Number(s["conf_rank"]),
    });
    reference.set(season, ranks);
  }

  const built = buildDivision(regular, reference, playoffTeams);
  const analysis = analyseDivision(built.forecasts);
  const suspect = built.checks.filter((c) => !c.fieldAgrees).map((c) => c.season);
  const withoutSuspect =
    suspect.length > 0 && suspect.length < built.checks.length
      ? analyseDivision(
          built.forecasts.filter((f) => !suspect.includes(f.season)),
          undefined,
          Math.min(3, built.checks.length - suspect.length),
        )
      : null;
  const subject = [
    "server/src/lib/season/playoff-sim.ts",
    "server/src/lib/season/playoff-sim-input.ts",
    "server/src/lib/season/nfl-tiebreak.ts",
    "server/src/lib/forecast/elo.ts",
    "server/src/lib/season/playoff-odds-study.ts",
    "server/src/lib/season/playoff-uncertainty-study.ts",
    "server/src/lib/season/playoff-division-study.ts",
    "server/src/scripts/playoff-division-study.ts",
  ].map((path) => ({ path, lastCommit: git("log", "-1", "--format=%H", "HEAD", "--", path) }));
  const result = {
    experiment: "EXP-042",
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
    registered: D_REGISTERED,
    data: {
      games: { fixture: GAMES, sha256: gamesSha, rows: gameRows.length },
      standings: { fixture: STANDINGS, sha256: standingsSha },
    },
    checks: built.checks,
    runs: built.runs,
    scoreDependentShare: built.scoreDependentShare,
    analysis,
    /** Only when the reference's playoff field is wrong for a season: the same analysis without it. */
    withoutSuspectSeasons: withoutSuspect && { excluded: suspect, analysis: withoutSuspect },
    forecasts: built.forecasts,
  };
  mkdirSync(out, { recursive: true });
  const file = join(out, "exp-042-result.json");
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ file, run: result.run, checks: built.checks, analysis }, null, 2));
}

try {
  main();
  process.exit(0);
} catch (err: unknown) {
  console.error(errorText(err));
  process.exit(1);
}
