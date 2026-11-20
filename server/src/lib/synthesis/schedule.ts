/**
 * Task 008 — the refit schedule. Weights are refit once a year, before the
 * season (from August 1, UTC), on the out-of-sample forecasts of every
 * completed season, with the gate re-read from the latest Task 007-style
 * report. They are never refit during a season, so one season's
 * prospective record carries one synthesis version. Pure.
 */

export const REFIT_RULE =
  "once a year from August 1 (UTC), before the season, on every completed season's out-of-sample forecasts; never mid-season";

/** The season a refit at `now` serves: August onward is that year's season, January–July the previous. */
export const servedSeason = (now: Date): number =>
  now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;

/** @returns firstOos … served − 1, the completed seasons a refit for `served` may use */
export function trainingSeasonsFor(served: number, firstOos: number): number[] {
  return Array.from({ length: Math.max(0, served - firstOos) }, (_, i) => firstOos + i);
}

/** @param lastServed the season the current production version serves, or null when none exists */
export function refitDue(lastServed: number | null, now: Date): boolean {
  return lastServed === null || servedSeason(now) > lastServed;
}
