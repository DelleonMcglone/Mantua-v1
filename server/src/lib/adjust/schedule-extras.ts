/**
 * Task 004 — what the adjustments need from nflverse `games.csv` beyond
 * the canonical schedule: rest days (fixed by the schedule well before
 * game week), the neutral-site flag, the kickoff hour on the Eastern
 * clock, and each side's starting quarterback (`home_qb_id`). The starter
 * is only ever used at the inactives decision time (kickoff − 1 h), when
 * starters are announced; the report-time forecast never reads it. Pure.
 */

import { num, readCsv, str } from "./csv.ts";

export interface GameExtra {
  gameId: string;
  homeRest: number | null;
  awayRest: number | null;
  neutral: boolean;
  kickoffHourEt: number;
  homeQb: string | null;
  awayQb: string | null;
}

/** One entry per game id; preseason rows are skipped. */
export function parseGameExtras(csv: string): Map<string, GameExtra> {
  const out = new Map<string, GameExtra>();
  for (const r of readCsv(csv)) {
    if (r["game_type"] === "PRE" || !r["game_id"]) continue;
    const hour = Number((r["gametime"] ?? "13:00").split(":")[0]);
    out.set(r["game_id"], {
      gameId: r["game_id"],
      homeRest: num(r["home_rest"]),
      awayRest: num(r["away_rest"]),
      neutral: r["location"] === "Neutral",
      kickoffHourEt: Number.isFinite(hour) ? hour : 13,
      homeQb: str(r["home_qb_id"]),
      awayQb: str(r["away_qb_id"]),
    });
  }
  return out;
}
