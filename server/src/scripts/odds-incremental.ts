/**
 * Task 001 (D-152) — the incremental command for upcoming games.
 *
 *   npm run odds:incremental -w @mantua/server
 *
 * Refreshes the current season's schedule from nflverse (kickoffs move,
 * scores land), reads the current board from The Odds API once, matches,
 * derives and writes it with `as_of` = now. Meant to be called by the cron
 * job a few times a day; every call costs one credit per market per region.
 */

import { db } from "../db/client.ts";
import { runLiveIngest } from "../lib/odds/ingest.ts";
import { seasonOf } from "../lib/odds/report-read.ts";
import { dbSink } from "../lib/odds/sink.ts";
import { upsertCanonicalGames } from "../lib/odds/store-schedule.ts";
import { THE_ODDS_API_NAME } from "../lib/odds/the-odds-api.ts";
import { providerFromEnv } from "./odds-provider.ts";
import { fetchSchedule } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

async function main(): Promise<void> {
  const season = seasonOf(new Date());
  const provider = providerFromEnv();
  const games = await fetchSchedule([season]);
  await upsertCanonicalGames(db, games);
  const { snapshot, matches, derived } = await runLiveIngest(
    provider,
    dbSink(db, THE_ODDS_API_NAME, "live"),
    games,
  );
  const unmatched = matches.filter((m) => m.status !== "matched");
  console.log(
    JSON.stringify({
      season,
      asOf: new Date(snapshot.snapshotAt).toISOString(),
      events: snapshot.events.length,
      rejected: snapshot.rejected,
      rawRows: derived.raw.length,
      consensusRows: derived.consensus.length,
      unmatched: unmatched.map((m) => ({
        id: m.providerEventId,
        status: m.status,
        detail: m.detail,
      })),
      creditsRemaining: snapshot.creditsRemaining,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
