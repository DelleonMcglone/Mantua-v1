/**
 * Task 001 (D-152) — the historical backfill.
 *
 *   npm run odds:backfill -w @mantua/server -- seasons=2020-2025 [dry=1] [lead=7] [daily=16]
 *
 * Per season: the nflverse schedule is upserted, a snapshot plan is built
 * (daily grid plus T−24 h / T−6 h / T−1 h / T−5 min per kickoff slot), and
 * every timestamp not already in the fetch ledger is pulled from The Odds
 * API and written. `dry=1` prints the plan and its credit cost instead.
 * The loop stops at ODDS_API_CREDIT_FLOOR; re-running resumes.
 */

import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { runIngest } from "../lib/odds/ingest.ts";
import { dbSink } from "../lib/odds/sink.ts";
import { planSeasonSnapshots } from "../lib/odds/snapshot-plan.ts";
import { upsertCanonicalGames } from "../lib/odds/store-schedule.ts";
import { THE_ODDS_API_NAME } from "../lib/odds/the-odds-api.ts";
import { providerFromEnv } from "./odds-provider.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2020-2025"));
  const dry = arg("dry", "0") === "1";
  const leadDays = Number(arg("lead", "7"));
  const dailyHourUtc = Number(arg("daily", "16"));
  const schedule = await fetchSchedule(seasons);
  console.log(
    `schedule: ${String(schedule.length)} games across ${String(seasons.length)} season(s)`,
  );
  await upsertCanonicalGames(db, schedule);
  const creditsPerCall =
    10 * env.ODDS_API_MARKETS.split(",").length * env.ODDS_API_REGIONS.split(",").length;
  const provider = dry ? null : providerFromEnv();
  for (const season of seasons) {
    const games = schedule.filter((g) => g.season === season);
    const plan = planSeasonSnapshots(
      games.map((g) => g.kickoffMs),
      { leadDays, dailyHourUtc },
    );
    console.log(
      `\n== ${String(season)}: ${String(games.length)} games, ${String(plan.length)} snapshots planned (~${String(plan.length * creditsPerCall)} credits)`,
    );
    if (dry || !provider) continue;
    const summary = await runIngest({
      provider,
      sink: dbSink(db, THE_ODDS_API_NAME, "historical"),
      games,
      timestamps: plan,
      creditFloor: env.ODDS_API_CREDIT_FLOOR,
      log: (line) => {
        console.log(line);
      },
    });
    console.log(JSON.stringify(summary));
    if (summary.stoppedAtCreditFloor) {
      console.log("Stopped at the credit floor; re-run after the credits reset to resume.");
      break;
    }
  }
  console.log(
    "\nNext: npm run odds:report -w @mantua/server -- seasons=" + arg("seasons", "2020-2025"),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
