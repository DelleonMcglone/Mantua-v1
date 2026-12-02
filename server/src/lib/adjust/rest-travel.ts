/**
 * Task 004 (WS2) — rest and travel as model features, home minus away.
 *
 * Rest (days since each team's previous game, from the schedule, which is
 * fixed well before game week — flexed games included): the difference
 * clamped to ±7 and scaled to ±1; bye (13+ days) and short week (≤ 4 days,
 * the Thursday game) as differences of indicators. A Monday-to-Sunday
 * turnaround is 6 days and only enters through the difference. Travel,
 * for the visitor only: great-circle kilometres from its home stadium to
 * the venue (thousands), time zones crossed, and the "early West" body-
 * clock case (a Mountain or Pacific visitor in a game before 2 pm ET).
 * Neutral sites: travel terms are 0 — both teams travelled and the venue
 * is nobody's home (documented rule). Unknowns give 0, never a guess. Pure.
 */

import { distanceKm, homePlace } from "./geo.ts";

export interface SituationInput {
  season: number;
  home: string;
  away: string;
  neutral: boolean;
  homeRest: number | null;
  awayRest: number | null;
  /** Kickoff hour on the Eastern clock (13 for 1 pm ET). */
  kickoffHourEt: number;
}

export interface SituationFeatures {
  restDiff: number;
  byeDiff: number;
  shortDiff: number;
  awayKm1000: number;
  tzShift: number;
  earlyWest: number;
}

const ind = (b: boolean): number => (b ? 1 : 0);

export function restTravelFeatures(s: SituationInput): SituationFeatures {
  const f: SituationFeatures = {
    restDiff: 0,
    byeDiff: 0,
    shortDiff: 0,
    awayKm1000: 0,
    tzShift: 0,
    earlyWest: 0,
  };
  if (s.homeRest !== null && s.awayRest !== null) {
    f.restDiff = Math.max(-7, Math.min(7, s.homeRest - s.awayRest)) / 7;
    f.byeDiff = ind(s.homeRest >= 13) - ind(s.awayRest >= 13);
    f.shortDiff = ind(s.homeRest <= 4) - ind(s.awayRest <= 4);
  }
  const venue = homePlace(s.home, s.season);
  const visitor = homePlace(s.away, s.season);
  if (s.neutral || !venue || !visitor) return f;
  f.awayKm1000 = distanceKm(visitor, venue) / 1000;
  f.tzShift = Math.abs(venue.tz - visitor.tz);
  f.earlyWest = ind(visitor.tz <= -2 && venue.tz >= -1 && s.kickoffHourEt < 14);
  return f;
}
