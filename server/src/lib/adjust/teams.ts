/**
 * Task 004 — nflverse team abbreviations (JAX, OAK, SD, STL, LAR, WSH…)
 * to Mantua's canonical codes (JAC, LV, LAC, LA, WAS), so every source
 * keys the same franchise the same way. Pure.
 */

import { teamKeyFromAbbreviation } from "../odds/team-map.ts";

export const teamCode = (abbreviation: string): string =>
  teamKeyFromAbbreviation(abbreviation).replace(/^nfl:/, "");
