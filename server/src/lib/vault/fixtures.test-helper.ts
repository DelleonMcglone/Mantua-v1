/**
 * Task 007 — shared test fixtures for the vault tests: a games.csv with
 * one row before, inside and after the vault, and fake vault dependencies
 * (an in-memory access log and a plan status). Test support only.
 */

import type { VaultDeps, VaultLogEntry } from "./access.ts";

export const HEADER =
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,result,total,overtime,old_game_id,gsis,nfl_detail_id,pfr,pff,espn,ftn,away_rest,home_rest,away_moneyline,home_moneyline,spread_line,away_spread_odds,home_spread_odds,total_line,under_odds,over_odds,div_game,roof,surface,temp,wind,away_qb_id,home_qb_id,away_qb_name,home_qb_name,away_coach,home_coach,referee,stadium_id,stadium";
export const row = (season: number) =>
  `${String(season)}_01_DET_KC,${String(season)},REG,1,${String(season)}-09-07,Thursday,20:20,DET,21,KC,20,Home,-1,41,0,,,,,,,,7,7,205,-250,4.5,-110,-110,53,-105,-115,0,outdoors,grass,,,,,,,,,,KAN00,Arrowhead`;
export const CSV = [HEADER, row(2005), row(2007), row(2010)].join("\n");

/** Fake vault dependencies: an in-memory log and a plan status. */
export function deps(
  over: Partial<{ tracked: boolean; clean: boolean; log: VaultLogEntry[] }> = {},
): VaultDeps & { log: VaultLogEntry[] } {
  const log = over.log ?? [];
  return {
    log,
    planStatus: () => ({
      exists: true,
      tracked: over.tracked ?? true,
      clean: over.clean ?? true,
      commit: "abc123",
      sha256: "f00d",
    }),
    readLog: () => [...log],
    appendLog: (e) => {
      log.push(e);
    },
    now: () => new Date("2026-11-18T12:00:00Z"),
    gitHead: () => "def456",
  };
}
