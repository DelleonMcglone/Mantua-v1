/**
 * EXP-036 — run the pre-registered de-vig comparison
 * (docs/experiments/exp-036-devig-preregistration.md). Read-only: one
 * READ ONLY transaction, nothing written to the database.
 *
 * Refuses to run unless the pre-registration is already on origin/main
 * (lib/gate/prereg.ts: a plan must be committed before every run it governs).
 *
 *   npm run devig:study -w @mantua/server -- --out <dir>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import {
  bookLevel,
  FORECAST_TIMES,
  HYPOTHESES,
  MAX_SNAPSHOT_AGE_MS,
  scoreGames,
  STUDY_RESAMPLES,
  STUDY_SEED,
  summarize,
  testFamily,
  type BookPriceRow,
  type StudyGame,
} from "../lib/benchmark/devig-study.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import { errorText } from "../lib/error-text.ts";

const PREREG = "docs/experiments/exp-036-devig-preregistration.md";
const SEASON = 2025;

const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    cwd: join(import.meta.dirname, "../../.."),
  }).trim();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const out =
    arg("out") ?? join(import.meta.dirname, "../../../docs/experiments/exp-036-artifacts");
  const preregCommit = git("log", "-1", "--format=%H %ct", "origin/main", "--", PREREG);
  if (!preregCommit) throw new Error(`${PREREG} is not on origin/main; refusing to run`);
  const [preregSha, preregCt] = preregCommit.split(" ");
  const runMs = Date.now();
  const timing = preregistered({ name: "EXP-036", commitMs: Number(preregCt) * 1000 }, [
    { runId: "exp-036-run", createdMs: runMs },
  ]);
  if (!timing.pass) throw new Error("run is not after the pre-registration commit");

  const { games, rowCount } = await db.transaction(async (tx) => {
    await tx.execute(sql.raw("set transaction read only"));
    const g = (
      await tx.execute(sql`
        select game_id, season_type, week, kickoff_at, home_score, away_score
        from canonical_games
        where season = ${SEASON} and home_score is not null and away_score is not null
        order by kickoff_at, game_id`)
    ).rows as {
      game_id: string;
      season_type: string;
      week: number;
      kickoff_at: Date;
      home_score: number;
      away_score: number;
    }[];
    // Canonical orientation (home = the schedule's home team, neutral-site
    // swaps already applied when the snapshot was ingested, rows.ts).
    const r = (
      await tx.execute(sql`
        select n.canonical_game_id, n.as_of, n.bookmaker_key, n.raw_home_price, n.raw_away_price
        from no_vig_probabilities n
        join canonical_games c on c.game_id = n.canonical_game_id
        where c.season = ${SEASON} and n.provider = 'the-odds-api' and not n.in_play
          and n.no_vig_method = 'proportional'`)
    ).rows as {
      canonical_game_id: string;
      as_of: Date;
      bookmaker_key: string;
      raw_home_price: number | string | null;
      raw_away_price: number | string | null;
    }[];
    const byGame = new Map<string, BookPriceRow[]>();
    for (const x of r) {
      if (x.raw_home_price === null || x.raw_away_price === null) continue;
      const list = byGame.get(x.canonical_game_id) ?? [];
      list.push({
        asOfMs: new Date(x.as_of).getTime(),
        book: x.bookmaker_key,
        homePrice: Number(x.raw_home_price),
        awayPrice: Number(x.raw_away_price),
      });
      byGame.set(x.canonical_game_id, list);
    }
    const games: StudyGame[] = g.map((x) => ({
      gameId: x.game_id,
      kickoffMs: new Date(x.kickoff_at).getTime(),
      week: `${x.season_type}-${String(x.week)}`,
      homeScore: x.home_score,
      awayScore: x.away_score,
      rows: byGame.get(x.game_id) ?? [],
    }));
    return { games, rowCount: r.length };
  });

  const { scored, exclusions, maxShinAdditiveGap } = scoreGames(games);
  const family = testFamily(scored);
  const result = {
    experiment: "EXP-036",
    preregistration: {
      path: PREREG,
      commit: preregSha,
      committedAt: new Date(Number(preregCt) * 1000).toISOString(),
    },
    run: { at: new Date(runMs).toISOString(), commit: git("rev-parse", "HEAD"), timing },
    config: {
      season: SEASON,
      seed: STUDY_SEED,
      resamples: STUDY_RESAMPLES,
      forecastTimesMs: FORECAST_TIMES,
      maxSnapshotAgeMs: MAX_SNAPSHOT_AGE_MS,
      aggregate: "median",
      hypotheses: HYPOTHESES,
      alpha: 0.05,
      correction: "holm",
    },
    data: {
      games: games.length,
      bookRows: rowCount,
      scored: {
        t24: scored.filter((s) => s.time === "t24").length,
        t1: scored.filter((s) => s.time === "t1").length,
      },
    },
    exclusions,
    maxShinAdditiveGap,
    family,
    summary: summarize(scored),
    bookLevel: bookLevel(scored),
  };
  mkdirSync(out, { recursive: true });
  const file = join(out, "exp-036-result.json");
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(
    JSON.stringify({ file, data: result.data, exclusions, maxShinAdditiveGap, family }, null, 2),
  );
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(errorText(err));
    process.exit(1);
  });
