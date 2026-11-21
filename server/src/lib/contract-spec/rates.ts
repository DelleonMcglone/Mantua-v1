/**
 * Task 013 — historical NFL rates used when a forecaster cannot provide a
 * probability a contract's rules need. Each carries its count and source
 * so every use is stated in the output. Measured 2026-11-21 from nflverse
 * `games.csv` (the Task 001 schedule source), regular season 2017–2025,
 * the 10-minute overtime era. Playoff games cannot end tied (NFL rule).
 */

export interface Rate {
  rate: number;
  events: number;
  games: number;
  seasons: string;
  source: string;
}

const SOURCE = "nflverse games.csv, read 2026-11-21";

export const TIE_RATE: { regularSeason: Rate; postseason: Rate } = {
  regularSeason: {
    rate: 8 / 2383,
    events: 8,
    games: 2383,
    seasons: "2017-2025 REG",
    source: SOURCE,
  },
  postseason: {
    rate: 0,
    events: 0,
    games: 111,
    seasons: "2017-2025 POST",
    source: "NFL rule: playoff games cannot tie",
  },
};

/** Games tied at the end of regulation (went to overtime). */
export const REGULATION_TIE_RATE: Rate = {
  rate: 131 / 2383,
  events: 131,
  games: 2383,
  seasons: "2017-2025 REG",
  source: SOURCE,
};
