/**
 * Task 006 — what the two live calibration scripts share: the current NFL
 * season, a fresh nflverse schedule written into the cache (so the loaders
 * read today's file), and clearing the current season's cached files so a
 * forecast is built from today's data, never last week's download.
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NFLVERSE_GAMES_URL } from "../lib/forecast/nflverse.ts";

/** The NFL season a date belongs to: August onward is that year's season; January–July the previous. */
export const seasonOf = (d: Date): number =>
  d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;

export async function freshSchedule(dir: string): Promise<string> {
  const res = await fetch(NFLVERSE_GAMES_URL, { redirect: "follow" });
  if (!res.ok) throw new Error(`nflverse games.csv: HTTP ${String(res.status)}`);
  const text = await res.text();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "games.csv"), text);
  return text;
}

/** Remove the season's cached files (and the player crosswalk) so the loaders download them again. */
export function clearSeason(dir: string, season: number): void {
  const y = String(season);
  for (const name of [
    `play_by_play_${y}.csv.gz`,
    `stats_team_week_${y}.csv`,
    `injuries_${y}.csv`,
    `stats_player_week_${y}.csv`,
    `snap_counts_${y}.csv`,
    "players.csv",
  ]) {
    const p = join(dir, name);
    if (existsSync(p)) rmSync(p);
  }
}
