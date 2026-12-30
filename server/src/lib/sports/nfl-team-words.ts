/**
 * A team the user named, from Mantua's own list of names: its full name,
 * its city, its nickname or its code. No schedule and no feed is read, so
 * what it answers holds no source's data.
 */

import { TEAM_NAME_KEYS, teamKeyFromAbbreviation } from "../odds/team-map.ts";

/** What users write that the last word of a full name does not give. */
const NICKNAMES: Readonly<Record<string, string>> = {
  niners: "SF",
  bucs: "TB",
  jags: "JAC",
  jax: "JAC",
  pats: "NE",
  phins: "MIA",
  lar: "LA",
  wsh: "WAS",
};

/** Every full name, as it is written: "Kansas City Chiefs". */
export const KNOWN_TEAM_NAMES: readonly string[] = Object.keys(TEAM_NAME_KEYS).map((n) =>
  n.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()),
);

const TITLE = (s: string): string =>
  s.replace(/(^|[ .])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
/** Code → the franchise's name today: the first name listed that is not a former one. */
export const NFL_NAMES: ReadonlyMap<string, string> = (() => {
  const former = /oakland|san diego|st\.? louis|football team|redskins/;
  const m = new Map<string, string>();
  for (const [name, code] of Object.entries(TEAM_NAME_KEYS))
    if (!former.test(name) && !m.has(code)) m.set(code, TITLE(name));
  return m;
})();

const CODES: ReadonlySet<string> = new Set(Object.values(TEAM_NAME_KEYS));

/** @returns the codes of every team the words fit: one, several ("New York") or none */
export function nflTeamsNamed(words: string): string[] {
  const w = words.trim().toLowerCase().replace(/^the /, "").replace(/\s+/g, " ");
  if (w.length === 0) return [];
  const direct = [TEAM_NAME_KEYS, NICKNAMES].find((names) => Object.hasOwn(names, w))?.[w];
  if (direct) return [direct];
  const code = teamKeyFromAbbreviation(w).replace(/^nfl:/, "");
  if (CODES.has(code)) return [code];
  // "NY Giants", "KC Chiefs": the city's initials before the nickname.
  const [short, nickname, ...more] = w.split(" ");
  const initials = Object.entries(TEAM_NAME_KEYS).filter(([name]) => {
    const words = name.split(" ");
    const city = words.slice(0, -1).map((x) => x[0]);
    return city.length > 1 && city.join("") === short && words.at(-1) === nickname;
  });
  if (more.length === 0 && initials.length > 0) return [...new Set(initials.map(([, c]) => c))];
  return [
    ...new Set(
      Object.entries(TEAM_NAME_KEYS)
        .filter(([name]) => name.endsWith(` ${w}`) || name.startsWith(`${w} `))
        .map(([, c]) => c),
    ),
  ];
}
