/**
 * Task 120 — the NFL teams, by full name. A name from a feed goes into a
 * follow-up prompt only when it is exactly one of these (or the team's
 * nickname alone), so no other text from a tool result can reach a prompt.
 */
const TEAMS: readonly string[] = [
  "Arizona Cardinals",
  "Atlanta Falcons",
  "Baltimore Ravens",
  "Buffalo Bills",
  "Carolina Panthers",
  "Chicago Bears",
  "Cincinnati Bengals",
  "Cleveland Browns",
  "Dallas Cowboys",
  "Denver Broncos",
  "Detroit Lions",
  "Green Bay Packers",
  "Houston Texans",
  "Indianapolis Colts",
  "Jacksonville Jaguars",
  "Kansas City Chiefs",
  "Las Vegas Raiders",
  "Los Angeles Chargers",
  "Los Angeles Rams",
  "Miami Dolphins",
  "Minnesota Vikings",
  "New England Patriots",
  "New Orleans Saints",
  "New York Giants",
  "New York Jets",
  "Philadelphia Eagles",
  "Pittsburgh Steelers",
  "San Francisco 49ers",
  "Seattle Seahawks",
  "Tampa Bay Buccaneers",
  "Tennessee Titans",
  "Washington Commanders",
];

const nickname = (team: string): string => team.slice(team.lastIndexOf(" ") + 1);
const KNOWN: ReadonlySet<string> = new Set([...TEAMS, ...TEAMS.map(nickname)]);

/**
 * @param name text from a feed
 * @returns whether it is exactly an NFL team's full name or nickname
 */
export function isTeamName(name: string): boolean {
  return KNOWN.has(name);
}

const escaped = (t: string): string => t.replace(/[^A-Za-z0-9 ]/g, "\\$&");
const WORDS: ReadonlyMap<string, RegExp> = new Map(
  TEAMS.map((t) => [nickname(t), new RegExp(`\\b${escaped(nickname(t))}\\b`, "i")]),
);

/** @returns whether the reader named this team, by its nickname, in a question of theirs */
export const isNamedIn = (team: string, asked: readonly string[]): boolean => {
  const word = WORDS.get(nickname(team));
  return word !== undefined && asked.some((q) => word.test(q));
};
