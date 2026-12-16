/**
 * Prints the in-play season of each league today, one `league season` pair
 * per line, for the history-ingest workflow's daily run. Reads nothing.
 *
 *   npm run history:in-play -w @mantua/server
 */
import { inPlaySeasons } from "../lib/historical/in-play.ts";

for (const { league, season } of inPlaySeasons(new Date()))
  console.log(`${league} ${String(season)}`);
