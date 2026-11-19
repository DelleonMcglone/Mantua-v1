/**
 * Task 001 (D-152) — nflverse `games.csv` as the canonical schedule.
 *
 * One row per game, regular season and playoffs, keyed by nflverse's
 * `game_id`; the kickoff converted from Eastern wall-clock to UTC with the
 * DST-aware helper the replay already uses; team abbreviations through the
 * alias table so JAX and OAK land on Mantua's keys. Scores are null until
 * the game is final. Pure: the caller fetches the CSV (`NFLVERSE_GAMES_URL`).
 */

import { easternToUtcMs, parseCsvLine } from "../forecast/nflverse.ts";
import { teamKeyFromAbbreviation } from "./team-map.ts";
import { requireSeasons, visibleSeason, type VaultAccess } from "../vault/seasons.ts";

export interface CanonicalGame {
  gameId: string;
  season: number;
  week: number;
  /** REG | POST (nflverse's WC, DIV, CON and SB). */
  seasonType: "REG" | "POST";
  homeTeamKey: string;
  awayTeamKey: string;
  kickoffMs: number;
  neutral: boolean;
  espnId: string | null;
  homeScore: number | null;
  awayScore: number | null;
}

const num = (s: string | undefined): number | null =>
  s === undefined || s === "" || s === "NA" ? null : Number.isFinite(Number(s)) ? Number(s) : null;

/**
 * Parse the schedule file.
 * @param csv the full `games.csv` text
 * @param seasons the seasons to keep, or null for every season in the file
 */
export function parseCanonicalGames(
  csv: string,
  seasons: ReadonlySet<number> | null,
  access?: VaultAccess,
): CanonicalGame[] {
  if (seasons) requireSeasons(seasons, access);
  const lines = csv.split(/\r?\n/).filter((l) => l.length > 0);
  const header = parseCsvLine(lines[0] ?? "");
  const col = (name: string) => header.indexOf(name);
  const c = {
    gameId: col("game_id"),
    season: col("season"),
    gameType: col("game_type"),
    week: col("week"),
    gameday: col("gameday"),
    gametime: col("gametime"),
    home: col("home_team"),
    away: col("away_team"),
    homeScore: col("home_score"),
    awayScore: col("away_score"),
    location: col("location"),
    espn: col("espn"),
  };
  const out: CanonicalGame[] = [];
  for (const line of lines.slice(1)) {
    const f = parseCsvLine(line);
    const season = Number(f[c.season]);
    const gameId = f[c.gameId];
    if (!gameId || !Number.isFinite(season) || (seasons && !seasons.has(season))) continue;
    if (!visibleSeason(season, access)) continue;
    const type = f[c.gameType] ?? "REG";
    if (type === "PRE") continue;
    const espn = f[c.espn];
    out.push({
      gameId,
      season,
      week: Number(f[c.week]),
      seasonType: type === "REG" ? "REG" : "POST",
      homeTeamKey: teamKeyFromAbbreviation(f[c.home] ?? ""),
      awayTeamKey: teamKeyFromAbbreviation(f[c.away] ?? ""),
      kickoffMs: easternToUtcMs(f[c.gameday] ?? "", f[c.gametime] || "00:00"),
      neutral: f[c.location] === "Neutral",
      espnId: espn && espn !== "NA" ? espn : null,
      homeScore: num(f[c.homeScore]),
      awayScore: num(f[c.awayScore]),
    });
  }
  return out;
}
