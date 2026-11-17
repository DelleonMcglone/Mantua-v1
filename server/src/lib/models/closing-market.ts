/**
 * Task 005 — the market proxy for the information test: the closing
 * moneyline in nflverse `games.csv`, de-vigged proportionally, for every
 * game of every season (playoffs included). It has no timestamp and is the
 * line at kickoff — later than either decision time and so the hardest
 * version of the market to beat (the owner approved it, 2026-11-17, because
 * the Task 001 feed holds only 2025). Used only as the market a model is
 * tested against, never as a model input. Pure.
 */

import { num, readCsv } from "../adjust/csv.ts";
import { twoWayNoVig } from "../odds/convert.ts";

/** game id → closing home-win probability, no vig. */
export function closingMarket(gamesCsv: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of readCsv(gamesCsv)) {
    const h = num(r["home_moneyline"]);
    const a = num(r["away_moneyline"]);
    if (h === null || a === null || !r["game_id"]) continue;
    const nv = twoWayNoVig(h, a, "proportional");
    if (nv) out.set(r["game_id"], nv.home);
  }
  return out;
}
