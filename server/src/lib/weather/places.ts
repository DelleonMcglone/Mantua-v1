/**
 * Where a game outside the NFL is played, from the city and state the
 * schedule feed names for its venue (migration 0076): the place's point
 * from the US Census Bureau's Gazetteer (us-places-data.ts, public domain).
 * US only, the only area Mantua's forecast source covers (owner,
 * 2026-12-15). A city not found is "no location", never a guess.
 */

import { US_PLACES } from "./us-places-data.ts";

/** A place's point, degrees. */
export interface Point {
  lat: number;
  lon: number;
}

const STATES: Readonly<Record<string, string>> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "puerto rico": "PR",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

const CODES = new Set(Object.values(STATES));

/** New York City's boroughs are not places of their own in the Gazetteer. */
const CITY_ALIAS: Readonly<Record<string, string>> = {
  "NY|bronx": "NY|new york",
  "NY|the bronx": "NY|new york",
  "NY|brooklyn": "NY|new york",
  "NY|queens": "NY|new york",
  "NY|flushing": "NY|new york",
  "NY|staten island": "NY|new york",
  "NY|manhattan": "NY|new york",
};

const US_COUNTRY = new Set(["usa", "us", "united states", "united states of america"]);

let index: Map<string, Point> | null = null;

function places(): Map<string, Point> {
  if (index) return index;
  const map = new Map<string, Point>();
  for (const line of US_PLACES.split("\n")) {
    const [state, name, lat, lon] = line.split("|");
    if (state && name && lat && lon)
      map.set(`${state}|${name}`, { lat: Number(lat), lon: Number(lon) });
  }
  index = map;
  return map;
}

/**
 * @param state a state's name ("Arizona") or code ("AZ")
 * @returns its two-letter code, or null when it is not a US state
 */
export function stateCode(state: string | null | undefined): string | null {
  const s = (state ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(s) && CODES.has(s.toUpperCase())) return s.toUpperCase();
  return STATES[s.toLowerCase()] ?? null;
}

/**
 * @param venue the city, state and country the feed gives
 * @returns true when the venue is in the United States
 */
export function isUsVenue(venue: { state?: string | null; country?: string | null }): boolean {
  const country = (venue.country ?? "").trim().toLowerCase();
  if (country !== "") return US_COUNTRY.has(country);
  return stateCode(venue.state) !== null;
}

const names = (city: string): string[] => {
  const c = city.trim().toLowerCase().replace(/\s+/g, " ");
  const out = [c];
  if (c.startsWith("saint ")) out.push(`st. ${c.slice(6)}`);
  if (c.startsWith("st. ")) out.push(`saint ${c.slice(4)}`);
  if (c.startsWith("st ")) out.push(`st. ${c.slice(3)}`, `saint ${c.slice(3)}`);
  if (c.startsWith("ft. ")) out.push(`fort ${c.slice(4)}`);
  if (c.startsWith("mt. ")) out.push(`mount ${c.slice(4)}`);
  return out;
};

/**
 * @param city the venue's city as the feed names it
 * @param state the venue's state, name or code
 * @returns the place's point, or null when the city is not on file
 */
export function usPlace(
  city: string | null | undefined,
  state: string | null | undefined,
): Point | null {
  const code = stateCode(state);
  if (!code || !city || city.trim() === "") return null;
  const map = places();
  for (const n of names(city)) {
    const key = `${code}|${n}`;
    const hit = map.get(CITY_ALIAS[key] ?? key);
    if (hit) return hit;
  }
  return null;
}
