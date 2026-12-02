/**
 * Weather in the analysis — where a home game is played and what is over
 * the field. Coordinates are Task 004's (adjust/geo.ts); the roof is the
 * stadium's own: a fixed roof makes the forecast irrelevant, a retractable
 * one is the home team's game-day choice, so the forecast is shown with
 * that caveat. Codes are Mantua's canonical ones.
 */

import { homePlace, type Place } from "../adjust/geo.ts";

export type Roof = "outdoor" | "fixed" | "retractable";

/** Every stadium not listed is open to the sky. */
const COVERED: Readonly<Record<string, Roof>> = {
  ARI: "retractable",
  ATL: "retractable",
  DAL: "retractable",
  HOU: "retractable",
  IND: "retractable",
  DET: "fixed",
  LA: "fixed",
  LAC: "fixed",
  LV: "fixed",
  MIN: "fixed",
  NO: "fixed",
};

export interface Stadium {
  code: string;
  place: Place;
  roof: Roof;
}

/**
 * @param teamKey the home team's key (`nfl:DAL`) or canonical code
 * @param season the season the game belongs to
 * @returns the home stadium, or null for a team Mantua has no place for
 */
export function homeStadium(teamKey: string | null, season: number): Stadium | null {
  const code = (teamKey ?? "").replace(/^nfl:/, "").toUpperCase();
  const place = homePlace(code, season);
  return place ? { code, place, roof: COVERED[code] ?? "outdoor" } : null;
}
