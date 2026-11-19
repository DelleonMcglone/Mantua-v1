/**
 * Task 081 §7 — nflverse's public schedule file as the historical market
 * benchmark for the replay.
 *
 * What it gives: one row per game with the CLOSING moneylines
 * (`home_moneyline` / `away_moneyline`, American), the spread, kickoff
 * date and Eastern time, scores, and ESPN's game id. What it does not
 * give: any timestamp on the line, opening prices, or per-book quotes —
 * so it can benchmark a forecast against the close, never against the
 * market "at forecast time". Coverage and licence are documented in
 * docs/tasks/081. Pure: the caller fetches the CSV.
 */

import { americanToProbability } from "../sports/espn-odds.ts";
import { requireSeasons, type VaultAccess } from "../vault/seasons.ts";

export interface NflverseGame {
  gameId: string;
  season: number;
  week: number;
  /** Kickoff, unix ms, from gameday + gametime (Eastern). */
  kickoffMs: number;
  home: string;
  away: string;
  homeMoneyline: number | null;
  awayMoneyline: number | null;
  spreadLine: number | null;
  homeScore: number | null;
  awayScore: number | null;
  espnId: string | null;
  /** Closing no-vig home probability, bps (proportional), when both lines exist. */
  closingHomeBps: number | null;
  /** Task 085 — a neutral-site game gets no home-field credit. */
  neutral: boolean;
}

/** Eastern wall-clock → UTC ms, honouring the DST rule for the date. */
export function easternToUtcMs(date: string, time: string): number {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "shortOffset",
  }).formatToParts(new Date(guess));
  const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = /GMT([+-]\d+)/.exec(off);
  const hours = m ? Number(m[1]) : -5;
  return guess - hours * 3_600_000;
}

export function noVigHomeBps(homeMl: number | null, awayMl: number | null): number | null {
  if (homeMl === null || awayMl === null) return null;
  const h = americanToProbability(String(homeMl));
  const a = americanToProbability(String(awayMl));
  if (h === null || a === null) return null;
  return Math.round((h / (h + a)) * 10_000);
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const num = (s: string | undefined): number | null =>
  s === undefined || s === "" || s === "NA" ? null : Number.isFinite(Number(s)) ? Number(s) : null;

/** Parse nflverse `games.csv` into one season's rows (regular season only). */
export function parseNflverseGames(
  csv: string,
  season: number,
  access?: VaultAccess,
): NflverseGame[] {
  requireSeasons([season], access);
  const lines = csv.split(/\r?\n/).filter((l) => l.length > 0);
  const header = parseCsvLine(lines[0] ?? "");
  const col = (name: string) => header.indexOf(name);
  const idx = {
    gameId: col("game_id"),
    season: col("season"),
    gameType: col("game_type"),
    week: col("week"),
    gameday: col("gameday"),
    gametime: col("gametime"),
    home: col("home_team"),
    away: col("away_team"),
    homeMl: col("home_moneyline"),
    awayMl: col("away_moneyline"),
    spread: col("spread_line"),
    homeScore: col("home_score"),
    awayScore: col("away_score"),
    espn: col("espn"),
    location: col("location"),
  };
  const out: NflverseGame[] = [];
  for (const line of lines.slice(1)) {
    const f = parseCsvLine(line);
    if (Number(f[idx.season]) !== season) continue;
    if (idx.gameType >= 0 && f[idx.gameType] !== "REG") continue;
    const homeMoneyline = num(f[idx.homeMl]);
    const awayMoneyline = num(f[idx.awayMl]);
    out.push({
      gameId: f[idx.gameId] ?? "",
      season,
      week: Number(f[idx.week]),
      kickoffMs: easternToUtcMs(f[idx.gameday] ?? "", f[idx.gametime] ?? "00:00"),
      home: f[idx.home] ?? "",
      away: f[idx.away] ?? "",
      homeMoneyline,
      awayMoneyline,
      spreadLine: num(f[idx.spread]),
      homeScore: num(f[idx.homeScore]),
      awayScore: num(f[idx.awayScore]),
      espnId: f[idx.espn] && f[idx.espn] !== "NA" ? f[idx.espn] : null,
      closingHomeBps: noVigHomeBps(homeMoneyline, awayMoneyline),
      neutral: idx.location >= 0 && f[idx.location] === "Neutral",
    });
  }
  return out;
}

export const NFLVERSE_GAMES_URL =
  "https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv";

/** Task 085 — a schedule row as the replay's game row (ESPN id as the key when present). */
export function nflverseToGameRow(g: NflverseGame): {
  id: string;
  startsAt: number;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  final: boolean;
  week: number;
  neutral: boolean;
  nflverseId: string;
} {
  return {
    id: g.espnId ?? g.gameId,
    startsAt: g.kickoffMs,
    home: g.home,
    away: g.away,
    homeScore: g.homeScore ?? 0,
    awayScore: g.awayScore ?? 0,
    final: g.homeScore !== null && g.awayScore !== null,
    week: g.week,
    neutral: g.neutral,
    nflverseId: g.gameId,
  };
}
