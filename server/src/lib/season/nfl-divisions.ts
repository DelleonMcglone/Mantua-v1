/**
 * Task 115 — the NFL's conferences and divisions, keyed by the canonical
 * team key (`nfl:` + the Sportradar abbreviation, team-alias.ts). The
 * playoff picture groups the official seeds by conference with this; it
 * computes no seed itself. Pure.
 */

export type Conference = "AFC" | "NFC";

/** Division name → its four teams' canonical keys. */
export const NFL_DIVISIONS: Readonly<Record<string, readonly string[]>> = {
  "AFC East": ["nfl:BUF", "nfl:MIA", "nfl:NE", "nfl:NYJ"],
  "AFC North": ["nfl:BAL", "nfl:CIN", "nfl:CLE", "nfl:PIT"],
  "AFC South": ["nfl:HOU", "nfl:IND", "nfl:JAC", "nfl:TEN"],
  "AFC West": ["nfl:DEN", "nfl:KC", "nfl:LAC", "nfl:LV"],
  "NFC East": ["nfl:DAL", "nfl:NYG", "nfl:PHI", "nfl:WAS"],
  "NFC North": ["nfl:CHI", "nfl:DET", "nfl:GB", "nfl:MIN"],
  "NFC South": ["nfl:ATL", "nfl:CAR", "nfl:NO", "nfl:TB"],
  "NFC West": ["nfl:ARI", "nfl:LA", "nfl:SEA", "nfl:SF"],
};

const DIVISION_OF: ReadonlyMap<string, string> = new Map(
  Object.entries(NFL_DIVISIONS).flatMap(([division, keys]) =>
    keys.map((k) => [k, division] as const),
  ),
);

/**
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @returns the division's name, or null for a key outside the NFL
 */
export function divisionOf(teamKey: string): string | null {
  return DIVISION_OF.get(teamKey) ?? null;
}

/**
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @returns AFC or NFC, or null for a key outside the NFL
 */
export function conferenceOf(teamKey: string): Conference | null {
  const division = divisionOf(teamKey);
  return division === null ? null : division.startsWith("AFC") ? "AFC" : "NFC";
}
