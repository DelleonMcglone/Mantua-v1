/**
 * Print the next decision time (kickoff − 24 h or − 1 h) of an unplayed
 * game in (after, until], as an ISO time, or nothing when there is none.
 * The live recorder workflow sleeps until it and then records, so each
 * forecast lands minutes after its window opens.
 *
 *   npm run -s calibration:next-decision -w @mantua/server -- after=<ISO> until=<ISO> [data=<nflverse cache dir>]
 *
 * Reads the public nflverse schedule only; no database, no secrets.
 */

import { resolve } from "node:path";
import { nextDecisionTime } from "../lib/calibration/next-decision.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { errorText } from "../lib/error-text.ts";
import { freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { arg } from "./odds-shared.ts";

function timeArg(name: string): number {
  const ms = Date.parse(arg(name, ""));
  if (!Number.isFinite(ms)) throw new Error(`${name}= must be an ISO time`);
  return ms;
}

async function main(): Promise<void> {
  const afterMs = timeArg("after");
  const untilMs = timeArg("until");
  const season = seasonOf(new Date(afterMs));
  const csv = await freshSchedule(resolve(arg("data", "../.nflverse-cache")));
  const games = parseCanonicalGames(csv, new Set([season])).filter((g) => g.homeScore === null);
  const next = nextDecisionTime(games, afterMs, untilMs);
  if (next !== null) console.log(new Date(next).toISOString());
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
