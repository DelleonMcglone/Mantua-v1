/**
 * EXP-037 — run the pre-registered Glicko-2 vs Elo comparison
 * (docs/experiments/exp-037-glicko-preregistration.md) on the stored team
 * history. Read-only: one READ ONLY transaction, nothing written to the
 * database. Every history source is checked with
 * assertUse(source, "model_training") before its rows are read.
 *
 * Refuses to run unless the pre-registration is on origin/main.
 *
 *   npm run glicko:study -w @mantua/server -- --out <dir>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import {
  describe,
  EARLY_SEASON_GAMES,
  GLICKO_STUDY_RESAMPLES,
  GLICKO_STUDY_SEED,
  MIN_SCORED_GAMES,
  PRACTICAL_BRIER,
  runLeague,
  testFamily,
  WINDOW_FROM,
  WINDOW_TO,
  type LeagueRun,
} from "../lib/benchmark/glicko-study.ts";
import { DataUseRefused, assertUse } from "../lib/data-sources/registry.ts";
import { historyFinals, type HistoryRow } from "../lib/forecast/schedule-elo/history.ts";
import { LEAGUE_ELO_PARAMS } from "../lib/forecast/schedule-elo/model.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import { errorText } from "../lib/error-text.ts";

const PREREG = "docs/experiments/exp-037-glicko-preregistration.md";
const ROOT = join(import.meta.dirname, "../../..");

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", cwd: ROOT }).trim();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface Row {
  source_id: string;
  provider_game_id: string;
  provider_team_id: string;
  provider_opponent_id: string;
  team_abbreviation: string | null;
  is_home: boolean;
  team_score: number | string;
  opponent_score: number | string;
  game_starts_at: Date;
  season_type: string;
  extra_time: boolean;
}

async function main(): Promise<void> {
  const out = arg("out") ?? join(ROOT, "docs/experiments/exp-037-artifacts");
  const prereg = git("log", "-1", "--format=%H %ct", "origin/main", "--", PREREG);
  if (!prereg) throw new Error(`${PREREG} is not on origin/main; refusing to run`);
  const [preregSha, preregCt] = prereg.split(" ");
  const runMs = Date.now();
  const timing = preregistered({ name: "EXP-037", commitMs: Number(preregCt) * 1000 }, [
    { runId: "exp-037-run", createdMs: runMs },
  ]);
  if (!timing.pass) throw new Error("run is not after the pre-registration commit");

  const leagues = Object.keys(LEAGUE_ELO_PARAMS) as (keyof typeof LEAGUE_ELO_PARAMS)[];
  const runs: LeagueRun[] = [];
  const sources: Record<string, { allowed: string[]; refused: { id: string; reason: string }[] }> =
    {};
  const extraTime: Record<string, number> = {};

  await db.transaction(async (tx) => {
    await tx.execute(sql.raw("set transaction read only"));
    for (const league of leagues) {
      const reg = registryLeague(league);
      if (!reg) throw new Error(`${league} is not in the league registry`);
      const ids = (
        await tx.execute(
          sql`select distinct source_id from team_game_stats where league_slug = ${league}`,
        )
      ).rows as { source_id: string }[];
      const allowed: string[] = [];
      const refused: { id: string; reason: string }[] = [];
      for (const { source_id: id } of ids) {
        try {
          assertUse(id, "model_training");
          allowed.push(id);
        } catch (err) {
          if (!(err instanceof DataUseRefused)) throw err;
          refused.push({ id, reason: err.message });
        }
      }
      sources[league] = { allowed, refused };
      if (allowed.length === 0) {
        runs.push({ league, finals: 0, inWindow: 0, scored: [], ties: 0, noForecast: 0 });
        continue;
      }
      const rows = (
        await tx.execute(sql`
          select source_id, provider_game_id, provider_team_id, provider_opponent_id,
                 team_abbreviation, is_home, team_score, opponent_score, game_starts_at,
                 season_type, (stats ->> 'extra_time_for') is not null as extra_time
          from team_game_stats
          where league_slug = ${league}
            and source_id in (${sql.join(
              allowed.map((a) => sql`${a}`),
              sql`, `,
            )})
            and game_starts_at < ${new Date(WINDOW_TO * 1000)}
          order by game_starts_at, provider_game_id`)
      ).rows as unknown as Row[];
      const history: HistoryRow[] = rows.map((r) => ({
        providerGameId: r.provider_game_id,
        providerTeamId: r.provider_team_id,
        providerOpponentId: r.provider_opponent_id,
        teamAbbreviation: r.team_abbreviation,
        isHome: r.is_home,
        teamScore: Number(r.team_score),
        opponentScore: Number(r.opponent_score),
        startsAt: Math.floor(new Date(r.game_starts_at).getTime() / 1000),
        seasonType: r.season_type,
      }));
      const etGames = new Set(
        rows
          .filter(
            (r) =>
              r.extra_time &&
              r.is_home &&
              new Date(r.game_starts_at).getTime() / 1000 >= WINDOW_FROM,
          )
          .map((r) => r.provider_game_id),
      );
      extraTime[league] = etGames.size;
      const finals = historyFinals(league, reg.teamKeyBy, history);
      runs.push(runLeague(league, finals, LEAGUE_ELO_PARAMS[league]));
    }
  });

  const family = testFamily(runs);
  const result = {
    experiment: "EXP-037",
    preregistration: {
      path: PREREG,
      commit: preregSha,
      committedAt: new Date(Number(preregCt) * 1000).toISOString(),
    },
    run: { at: new Date(runMs).toISOString(), commit: git("rev-parse", "HEAD"), timing },
    config: {
      seed: GLICKO_STUDY_SEED,
      resamples: GLICKO_STUDY_RESAMPLES,
      window: {
        from: new Date(WINDOW_FROM * 1000).toISOString(),
        to: new Date(WINDOW_TO * 1000).toISOString(),
      },
      minScoredGames: MIN_SCORED_GAMES,
      earlySeasonGames: EARLY_SEASON_GAMES,
      practicalBrier: PRACTICAL_BRIER,
      eloParams: LEAGUE_ELO_PARAMS,
    },
    sources,
    leagues: runs.map((r) => ({
      league: r.league,
      finals: r.finals,
      inWindow: r.inWindow,
      scored: r.scored.length,
      ties: r.ties,
      noForecast: r.noForecast,
      extraTimeGamesInWindow: extraTime[r.league] ?? 0,
      all: describe(r.scored),
      early: describe(r.scored.filter((g) => g.early)),
    })),
    family,
  };
  mkdirSync(out, { recursive: true });
  const file = join(out, "exp-037-result.json");
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(
    JSON.stringify(
      {
        file,
        leagues: result.leagues.map((l) => ({
          league: l.league,
          scored: l.scored,
          early: l.all.early,
        })),
        family,
      },
      null,
      2,
    ),
  );
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(errorText(err));
    process.exit(1);
  });
