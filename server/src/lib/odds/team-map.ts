/**
 * Task 001 (D-152) — provider team names and schedule abbreviations onto
 * Mantua's team keys (`nfl:KC`, the `teamKey` vocabulary of provider.ts).
 *
 * The Odds API names teams in full ("Kansas City Chiefs"); nflverse uses
 * abbreviations, with the code a franchise had at the time (OAK before
 * 2020, SD before 2017, STL before 2016). Both land on one franchise key
 * here, so a relocation or rename never splits a team's history. The
 * canonical spelling is the one `team-alias.ts` already chose for the
 * persisted rows (WAS, JAC, LA). An unknown name is null, never a guess.
 */

import { teamKey } from "../sports/provider.ts";

/** Full provider name (lower-cased) → canonical abbreviation. 32 franchises plus old names. */
export const TEAM_NAME_KEYS: Readonly<Record<string, string>> = {
  "arizona cardinals": "ARI",
  "atlanta falcons": "ATL",
  "baltimore ravens": "BAL",
  "buffalo bills": "BUF",
  "carolina panthers": "CAR",
  "chicago bears": "CHI",
  "cincinnati bengals": "CIN",
  "cleveland browns": "CLE",
  "dallas cowboys": "DAL",
  "denver broncos": "DEN",
  "detroit lions": "DET",
  "green bay packers": "GB",
  "houston texans": "HOU",
  "indianapolis colts": "IND",
  "jacksonville jaguars": "JAC",
  "kansas city chiefs": "KC",
  "las vegas raiders": "LV",
  "oakland raiders": "LV",
  "los angeles chargers": "LAC",
  "san diego chargers": "LAC",
  "los angeles rams": "LA",
  "st. louis rams": "LA",
  "st louis rams": "LA",
  "miami dolphins": "MIA",
  "minnesota vikings": "MIN",
  "new england patriots": "NE",
  "new orleans saints": "NO",
  "new york giants": "NYG",
  "new york jets": "NYJ",
  "philadelphia eagles": "PHI",
  "pittsburgh steelers": "PIT",
  "san francisco 49ers": "SF",
  "seattle seahawks": "SEA",
  "tampa bay buccaneers": "TB",
  "tennessee titans": "TEN",
  "washington commanders": "WAS",
  "washington football team": "WAS",
  "washington redskins": "WAS",
};

/** Historic schedule codes → the franchise's current abbreviation. */
const HISTORIC_ABBREVIATIONS: Readonly<Record<string, string>> = {
  OAK: "LV",
  SD: "LAC",
  STL: "LA",
};

/**
 * A provider's full team name → Mantua team key.
 * @param name as the provider spells it, any case, surrounding whitespace ignored
 * @returns `nfl:XXX`, or null when the name is not a known NFL franchise
 */
export function teamKeyFromName(name: string): string | null {
  const abbr = TEAM_NAME_KEYS[name.trim().toLowerCase().replace(/\s+/g, " ")];
  return abbr ? teamKey("nfl", abbr) : null;
}

/**
 * A schedule or provider abbreviation → Mantua team key.
 * @param abbreviation nflverse (JAX, OAK), ESPN (WSH, LAR) or canonical code
 */
export function teamKeyFromAbbreviation(abbreviation: string): string {
  const upper = abbreviation.trim().toUpperCase();
  return teamKey("nfl", HISTORIC_ABBREVIATIONS[upper] ?? upper);
}
