/**
 * Task 004 — what the adjustments need from nflverse `games.csv` beyond
 * the canonical schedule: rest days (fixed by the schedule well before
 * game week), the neutral-site flag, the kickoff hour on the Eastern
 * clock, whether a neutral site is abroad, and each side's starting
 * quarterback (`home_qb_id`). International = a neutral-site regular-season
 * game anywhere but the two domestic neutral venues of 2016–2025 (State
 * Farm Stadium for the 49ers in 2020, Ford Field for Buffalo–Cleveland in
 * 2022); 2025's international games carry the home team's own stadium id
 * in the source, so stadium names cannot be used. The starter
 * is only ever used at the inactives decision time (kickoff − 1 h), when
 * starters are announced; the report-time forecast never reads it. Pure.
 */

import { num, readCsv, str } from "./csv.ts";
import { visibleSeason, type VaultAccess } from "../vault/seasons.ts";

export interface GameExtra {
  gameId: string;
  homeRest: number | null;
  awayRest: number | null;
  neutral: boolean;
  international: boolean;
  kickoffHourEt: number;
  homeQb: string | null;
  awayQb: string | null;
}

const DOMESTIC_NEUTRAL = new Set(["PHO00", "DET00"]);

/** One entry per game id; preseason rows are skipped. */
/** @param access vault access; without it, vault-season rows are left out (Task 007) */
export function parseGameExtras(csv: string, access?: VaultAccess): Map<string, GameExtra> {
  const out = new Map<string, GameExtra>();
  for (const r of readCsv(csv)) {
    if (r["game_type"] === "PRE" || !r["game_id"]) continue;
    if (!visibleSeason(Number(r["season"]), access)) continue;
    const hour = Number((r["gametime"] ?? "13:00").split(":")[0]);
    out.set(r["game_id"], {
      gameId: r["game_id"],
      homeRest: num(r["home_rest"]),
      awayRest: num(r["away_rest"]),
      neutral: r["location"] === "Neutral",
      international:
        r["location"] === "Neutral" &&
        r["game_type"] === "REG" &&
        !DOMESTIC_NEUTRAL.has(r["stadium_id"] ?? ""),
      kickoffHourEt: Number.isFinite(hour) ? hour : 13,
      homeQb: str(r["home_qb_id"]),
      awayQb: str(r["away_qb_id"]),
    });
  }
  return out;
}
