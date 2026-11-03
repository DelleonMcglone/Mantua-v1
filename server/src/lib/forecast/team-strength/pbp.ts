/**
 * Task 085 — per-game team efficiency lines from nflverse play-by-play.
 *
 * One line per (game, team on offence): real plays only (`play == 1`,
 * pass or run; no-plays and kneels/spikes are not football), EPA per play,
 * success rate, pass and rush splits, and the play count that says how
 * much to trust the number. Offence lines double as the opponent's defence
 * lines, keyed the other way. Point-in-time: a game's plays exist only
 * once the game is over, so a line is usable from the game's end onward.
 * Pure; the caller supplies the CSV text.
 */

import { parseCsvLine } from "../nflverse.ts";

export interface TeamGameLine {
  gameId: string;
  season: number;
  week: number;
  /** Game date, YYYY-MM-DD (the feed carries no clock; see snapshot cutoffs). */
  gameDate: string;
  seasonType: string;
  team: string;
  opponent: string;
  isHome: boolean;
  plays: number;
  epaSum: number;
  successSum: number;
  passPlays: number;
  passEpaSum: number;
  rushPlays: number;
  rushEpaSum: number;
}

const REAL_PLAY = new Set(["pass", "run"]);

export function parsePbp(csv: string): TeamGameLine[] {
  const lines = csv.split(/\r?\n/);
  const header = parseCsvLine(lines[0] ?? "");
  const col = (n: string) => header.indexOf(n);
  const c = {
    gameId: col("game_id"),
    season: col("season"),
    week: col("week"),
    date: col("game_date"),
    seasonType: col("season_type"),
    home: col("home_team"),
    away: col("away_team"),
    posteam: col("posteam"),
    defteam: col("defteam"),
    play: col("play"),
    playType: col("play_type"),
    epa: col("epa"),
    success: col("success"),
  };
  for (const [k, v] of Object.entries(c)) if (v < 0) throw new Error(`pbp: missing column ${k}`);
  const out = new Map<string, TeamGameLine>();
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const f = parseCsvLine(line);
    if (f[c.play] !== "1" || !REAL_PLAY.has(f[c.playType] ?? "")) continue;
    const epa = Number(f[c.epa]);
    if (!Number.isFinite(epa)) continue;
    const team = f[c.posteam] ?? "";
    const opp = f[c.defteam] ?? "";
    if (team === "" || opp === "") continue;
    const gameId = f[c.gameId] ?? "";
    const key = `${gameId}|${team}`;
    let t = out.get(key);
    if (!t) {
      t = {
        gameId,
        season: Number(f[c.season]),
        week: Number(f[c.week]),
        gameDate: f[c.date] ?? "",
        seasonType: f[c.seasonType] ?? "",
        team,
        opponent: opp,
        isHome: f[c.home] === team,
        plays: 0,
        epaSum: 0,
        successSum: 0,
        passPlays: 0,
        passEpaSum: 0,
        rushPlays: 0,
        rushEpaSum: 0,
      };
      out.set(key, t);
    }
    t.plays += 1;
    t.epaSum += epa;
    t.successSum += f[c.success] === "1" ? 1 : 0;
    if (f[c.playType] === "pass") {
      t.passPlays += 1;
      t.passEpaSum += epa;
    } else {
      t.rushPlays += 1;
      t.rushEpaSum += epa;
    }
  }
  return [...out.values()];
}
