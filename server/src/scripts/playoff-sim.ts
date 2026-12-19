/**
 * NFL playoff simulation from the stored schedule (`canonical_games`).
 * Read-only: one READ ONLY transaction, nothing written to the database.
 * Research output only: no model signal is approved (D-163), and nothing
 * here is shown to users.
 *
 *   npm run playoff:sim -w @mantua/server -- season=2026 sims=10000 model=elo
 *
 *   season   the season to simulate (default: the latest stored)
 *   sims     number of simulated seasons (default 10000)
 *   model    elo | even (default elo)
 *   through  treat games after this week as unplayed (to look back)
 *   seed     random seed (default 20261219)
 *   out      directory for playoff-sim.json and playoff-sim.md
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { assertUse } from "../lib/data-sources/registry.ts";
import { errorText } from "../lib/error-text.ts";
import {
  eloRatings,
  NFL_TEAMS,
  splitSeason,
  winProbability,
  type ScheduleRow,
  type SimModel,
} from "../lib/season/playoff-sim-input.ts";
import { simulatePlayoffs, type SimResult } from "../lib/season/playoff-sim.ts";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf("=");
    return i < 0 ? ([a, ""] as const) : ([a.slice(0, i), a.slice(i + 1)] as const);
  }),
);

function int(name: string, fallback?: number): number | undefined {
  const v = args.get(name);
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number`);
  return n;
}

interface Row {
  game_id: string;
  season: number;
  week: number;
  season_type: string;
  home_team_key: string;
  away_team_key: string;
  kickoff_at: Date;
  neutral_site: boolean;
  home_score: number | null;
  away_score: number | null;
}

const pc = (x: number) => (x === 0 ? "–" : x < 0.001 ? "<0.1%" : `${(x * 100).toFixed(1)}%`);

function markdown(r: SimResult, head: string): string {
  const lines = [head, ""];
  for (const conference of [...new Set(r.teams.map((t) => t.conference))]) {
    lines.push(
      `### ${conference}`,
      "",
      "| Team | Record | Mean wins | Playoffs | Division | Top seed | Conference | Champion |",
      "|---|---|---:|---:|---:|---:|---:|---:|",
    );
    for (const t of r.teams.filter((x) => x.conference === conference)) {
      const record = `${String(t.wins)}-${String(t.losses)}${t.ties ? `-${String(t.ties)}` : ""}`;
      lines.push(
        `| ${t.id.replace("nfl:", "")} | ${record} | ${t.meanWins.toFixed(1)} | ${pc(t.playoffs)} | ${pc(t.divisionTitle)} | ${pc(t.topSeed)} | ${pc(t.conferenceTitle)} | ${pc(t.championship)} |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const wanted = args.get("model") ?? "elo";
  if (wanted !== "elo" && wanted !== "even") throw new Error("model must be elo or even");
  const model: SimModel = wanted;
  const sims = int("sims", 10_000) ?? 10_000;
  const seed = int("seed", 20261219) ?? 20261219;
  const through = int("through");
  assertUse("nflverse", "model_training");

  const { season, rows } = await db.transaction(async (tx) => {
    await tx.execute(sql.raw("set transaction read only"));
    const latest = (await tx.execute(sql`select max(season)::int as season from canonical_games`))
      .rows[0] as { season: number | null } | undefined;
    const s = int("season", latest?.season ?? undefined);
    if (s === undefined) throw new Error("no stored schedule");
    const res = await tx.execute(sql`
      select game_id, season, week, season_type, home_team_key, away_team_key,
             kickoff_at, neutral_site, home_score, away_score
      from canonical_games where season in (${s}, ${s - 1})
      order by kickoff_at, game_id`);
    return { season: s, rows: res.rows as unknown as Row[] };
  });

  const schedule: ScheduleRow[] = rows.map((r) => ({
    gameId: r.game_id,
    season: r.season,
    week: r.week,
    seasonType: r.season_type,
    homeTeamKey: r.home_team_key,
    awayTeamKey: r.away_team_key,
    kickoffMs: new Date(r.kickoff_at).getTime(),
    neutral: r.neutral_site,
    homeScore: r.home_score,
    awayScore: r.away_score,
  }));
  const current = schedule.filter((r) => r.season === season);
  const previous = schedule.filter((r) => r.season === season - 1);
  if (current.filter((r) => r.seasonType === "REG").length === 0) {
    throw new Error(`no regular-season rows stored for ${String(season)}`);
  }
  const split = splitSeason(current, through);
  const ratings = model === "elo" ? eloRatings(current, previous, through) : undefined;
  const result = simulatePlayoffs({
    teams: NFL_TEAMS,
    played: split.played,
    remaining: split.remaining,
    prob: winProbability(model, ratings),
    sims,
    seed,
  });

  const meta = {
    season,
    model,
    sims,
    seed,
    throughWeek: through ?? null,
    lastPlayedWeek: split.lastPlayedWeek,
    playedGames: split.played.length,
    remainingGames: split.remaining.length,
    previousSeasonRows: previous.length,
    scoreDependentShare: result.scoreDependentSims / sims,
    at: new Date().toISOString(),
    note: "Research output. No model signal is approved (D-163); not for display.",
  };
  const head = [
    `## NFL ${String(season)} playoff simulation (${model}, ${String(sims)} seasons)`,
    "",
    `${String(split.played.length)} games played${split.lastPlayedWeek ? ` (through week ${String(split.lastPlayedWeek)})` : ""}, ${String(split.remaining.length)} to play. Seasons where a place among seeds 1–8 came down to points or a coin toss: ${(meta.scoreDependentShare * 100).toFixed(2)}%.`,
    "",
    "Research output: no model signal is approved, and this is not shown to users.",
  ].join("\n");
  const md = markdown(result, head);
  const out = args.get("out");
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, "playoff-sim.json"),
      `${JSON.stringify({ meta, ratings: ratings ? Object.fromEntries(ratings) : null, result }, null, 2)}\n`,
    );
    writeFileSync(join(out, "playoff-sim.md"), `${md}\n`);
  }
  console.log(md);
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(errorText(err));
    process.exit(1);
  });
