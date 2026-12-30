/**
 * The NFL reads both chats share: one team or matchup, one week, the table.
 * The model is given these whole as well; the card is where a reader checks
 * its words against every figure and sees whose data it is, so the source
 * credits are always on it. Percentages and times arrive as text ("58.4%",
 * "Sunday, January 3, 2027 at 1:00 PM ET") and are shown as they are. Pure.
 */
import { arr, count, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import {
  card,
  pairs,
  rowsOf,
  table,
  type FactAdapter,
  type FactCard,
  type FactPair,
  type FactTable,
} from "./fact-card.ts";
import {
  calendarDay,
  counted,
  dollars,
  easternTime,
  sentence,
  signed,
  text,
} from "./fact-words.ts";

const whole = (v: unknown): string | null => num(v)?.toString() ?? null;
const difference = (v: unknown): string | null => {
  const n = num(v);
  return n === null ? null : signed(n);
};
/** Polymarket's own timestamp, or the text the server made of it. */
const venueTime = (v: unknown): string | null => easternTime(v) ?? text(v);
/** "won 24-17" → "Won 24-17". */
const phrase = (v: unknown): string | null => sentence(v)?.replace(/\.$/, "") ?? null;

/** The limits, a missing venue and the credits, under every one of these cards. */
const credits = (data: Rec): (string | null)[] => [
  sentence(data["polymarket"]),
  sentence(data["note"]),
  sentence(data["limits"]),
  ...arr(data["sources"]).map((s) => text(s)),
];

/** Not found or unavailable: the server's own sentence. */
function silent(title: string, data: Rec): FactCard | null {
  if (data["status"] === "ok") return null;
  const said = sentence(data["note"]);
  return said === null ? null : card(title, { facts: [said] });
}

// ── games ───────────────────────────────────────────────────────────────────

interface Game {
  home: string;
  away: string;
  g: Rec;
  line: Rec | null;
  venue: Rec | null;
}
function readGame(g: Rec): Game | null {
  const home = text(g["home"]);
  const away = text(g["away"]);
  if (home === null || away === null) return null;
  return { home, away, g, line: rec(g["sportsbookConsensus"]), venue: rec(g["polymarket"]) };
}

/** The server keys each percentage by the team's name. */
const wins = (from: Rec | null, team: string): string | null =>
  text(rec(from?.["winPercent"])?.[team]);
const both = (from: Rec | null, { home, away }: Game): string | null => {
  const a = wins(from, away);
  const h = wins(from, home);
  return a === null || h === null ? null : `${away} ${a}, ${home} ${h}`;
};
const weekOf = (r: Rec): string | null => {
  const week = count(r["week"]);
  return week === null ? null : `${String(week)}${r["playoffs"] === true ? " (playoffs)" : ""}`;
};
/** The final score, or why there is none. */
const outcome = (g: Rec): string | null => text(g["result"]) ?? phrase(g["status"]);

/** One game, every figure in a row of its own. */
function gamePairs(game: Game): FactPair[] {
  const { g, line, venue } = game;
  const first = rec(line?.["firstRecorded"]);
  return pairs([
    ["Next game", `${game.away} at ${game.home}`],
    ["Week", weekOf(g)],
    ["Kickoff", text(g["kickoff"])],
    ["Stadium", g["neutralSite"] === true ? "Neutral site" : null],
    ["Status", outcome(g)],
    ["Sportsbook consensus", both(line, game) ?? "Not recorded for this game yet"],
    ["Line movement", sentence(line?.["movement"])],
    ["First recorded", both(first, game)],
    ["First recorded at", text(first?.["asOf"])],
    ["Sportsbooks", count(line?.["sportsbooks"])?.toString() ?? null],
    ["Sportsbook line as of", text(line?.["asOf"])],
    [
      "Polymarket",
      both(venue, game) ?? (g["polymarket"] === null ? "No market found for this game" : null),
    ],
    ["Polymarket liquidity", dollars(venue?.["liquidityUsd"], 0)],
    ["Polymarket volume", dollars(venue?.["volumeUsd"], 0)],
    ["Polymarket price as of", venueTime(venue?.["updatedAt"])],
  ]);
}

const gameTable = (heading: string, games: readonly Game[]): FactTable[] =>
  table<Game>(
    heading,
    [
      { label: "Away", cell: (x) => x.away },
      { label: "Home", cell: (x) => x.home },
      { label: "Week", cell: ({ g }) => weekOf(g) },
      { label: "Kickoff", cell: ({ g }) => text(g["kickoff"]) },
      { label: "Result or status", cell: ({ g }) => outcome(g) },
      { label: "Site", cell: ({ g }) => (g["neutralSite"] === true ? "Neutral" : null) },
      { label: "Sportsbooks: away", numeric: true, cell: (x) => wins(x.line, x.away) },
      { label: "Sportsbooks: home", numeric: true, cell: (x) => wins(x.line, x.home) },
      { label: "Polymarket: away", numeric: true, cell: (x) => wins(x.venue, x.away) },
      { label: "Polymarket: home", numeric: true, cell: (x) => wins(x.venue, x.home) },
      { label: "Line movement", cell: ({ line }) => sentence(line?.["movement"]) },
      { label: "First recorded", cell: (x) => both(rec(x.line?.["firstRecorded"]), x) },
      {
        label: "First recorded at",
        cell: ({ line }) => text(rec(line?.["firstRecorded"])?.["asOf"]),
      },
      {
        label: "Sportsbooks",
        numeric: true,
        cell: ({ line }) => count(line?.["sportsbooks"])?.toString() ?? null,
      },
      { label: "Line as of", cell: ({ line }) => text(line?.["asOf"]) },
      {
        label: "Polymarket liquidity",
        numeric: true,
        cell: ({ venue }) => dollars(venue?.["liquidityUsd"], 0),
      },
      {
        label: "Polymarket volume",
        numeric: true,
        cell: ({ venue }) => dollars(venue?.["volumeUsd"], 0),
      },
      { label: "Polymarket as of", cell: ({ venue }) => venueTime(venue?.["updatedAt"]) },
    ],
    games,
  );

/** `nfl_week` → every game of the week. */
export const nflWeek: FactAdapter = (data) => {
  const said = silent("NFL week", data);
  if (said) return said;
  const games = rowsOf(data["games"], readGame);
  const week = count(data["week"]);
  if (games === null || games.length === 0 || week === null) return null;
  const season = count(data["season"]);
  return card(`NFL week ${String(week)}${season === null ? "" : `, ${String(season)} season`}`, {
    tables: gameTable("Games", games),
    notes: credits(data),
  });
};

// ── one team, or a matchup ──────────────────────────────────────────────────

const readTeam = (v: unknown): { name: string; t: Rec } | null => {
  const t = rec(v);
  const name = text(t?.["team"]);
  return t === null || name === null ? null : { name, t };
};

function averages(name: string, v: unknown): FactTable[] {
  const a = rec(v);
  const own = rec(a?.["offense"]);
  if (own === null) return [];
  const allowed = rec(a?.["allowed"]);
  const games = count(a?.["games"]);
  const keys = [...new Set([...Object.keys(own), ...Object.keys(allowed ?? {})])];
  return table<string>(
    `${name}: season averages${games === null ? "" : `, ${counted(games, "game")}`}`,
    [
      { label: "Average", cell: phrase },
      { label: "Offense", numeric: true, cell: (k) => whole(own[k]) },
      { label: "Allowed", numeric: true, cell: (k) => whole(allowed?.[k]) },
    ],
    keys.filter((k) => num(own[k]) !== null || num(allowed?.[k]) !== null),
  );
}

const lastGames = (name: string, v: unknown): FactTable[] =>
  table<Rec>(
    `${name}: last games`,
    [
      { label: "Date", cell: (r) => calendarDay(r["date"]) ?? text(r["date"]) },
      { label: "Week", cell: weekOf },
      { label: "Opponent", cell: (r) => text(r["opponent"]) },
      { label: "Where", cell: (r) => phrase(r["at"]) },
      { label: "Result", cell: (r) => phrase(r["result"]) },
    ],
    rowsOf(v, (r) => (text(r["opponent"]) === null ? null : r)) ?? [],
  );

/** `nfl_research` → both teams, the next game with its prices, and the history. */
export const nflResearch: FactAdapter = (data) => {
  const said = silent("NFL research", data);
  if (said) return said;
  const team = readTeam(data["team"]);
  if (team === null) return null;
  const opponent = readTeam(data["opponent"]);
  const teams = opponent === null ? [team] : [team, opponent];
  const next = rec(data["nextGame"]);
  const game = next === null ? null : readGame(next);
  const season = count(data["season"]);
  const named = teams.map((t) => t.name).join(" and ");
  return card(`${named}${season === null ? "" : `, ${String(season)} season`}`, {
    pairs: [
      ...(game === null ? [] : gamePairs(game)),
      ...pairs([["Weather", text(rec(data["weather"])?.["text"])]]),
    ],
    facts: [
      data["nextGame"] === null && data["matchup"] === undefined
        ? "No game is left on this season's recorded schedule."
        : null,
      sentence(data["matchup"]),
      sentence(data["headToHead"]),
    ].filter((f): f is string => f !== null),
    tables: [
      ...table<(typeof teams)[number]>(
        "Records",
        [
          { label: "Team", cell: (x) => x.name },
          { label: "Record", numeric: true, cell: ({ t }) => str(t["record"]), always: true },
          { label: "Division", cell: ({ t }) => text(t["division"]) },
          { label: "Division rank", numeric: true, cell: ({ t }) => whole(t["divisionRank"]) },
          { label: "Conference rank", numeric: true, cell: ({ t }) => whole(t["conferenceRank"]) },
          {
            label: "Point difference",
            numeric: true,
            cell: ({ t }) => difference(t["pointDifferential"]),
          },
        ],
        teams,
      ),
      ...teams.flatMap(({ name, t }) => [
        ...lastGames(name, t["lastGames"]),
        ...averages(name, t["averages"]),
      ]),
      ...gameTable("Later games", rowsOf(data["laterGames"], readGame) ?? []),
    ],
    notes: credits(data),
  });
};

// ── the table ───────────────────────────────────────────────────────────────

/** `nfl_table` → the standings, one table a division. */
export const nflTable: FactAdapter = (data) => {
  const said = silent("NFL standings", data);
  if (said) return said;
  const teams = rowsOf(data["teams"], (t) =>
    text(t["team"]) === null || text(t["division"]) === null ? null : t,
  );
  if (teams === null || teams.length === 0) return null;
  const divisions = [...new Set(teams.map((t) => text(t["division"]) ?? ""))];
  const season = count(data["season"]);
  return card(`NFL standings${season === null ? "" : `, ${String(season)} season`}`, {
    tables: divisions.flatMap((division) =>
      table<Rec>(
        division,
        [
          { label: "Rank", numeric: true, cell: (t) => whole(t["divisionRank"]) },
          { label: "Team", cell: (t) => text(t["team"]) },
          { label: "Record", numeric: true, cell: (t) => str(t["record"]) },
          { label: "Points for", numeric: true, cell: (t) => whole(t["pointsFor"]) },
          { label: "Points against", numeric: true, cell: (t) => whole(t["pointsAgainst"]) },
          {
            label: "Point difference",
            numeric: true,
            cell: (t) => difference(t["pointDifferential"]),
          },
          { label: "Conference rank", numeric: true, cell: (t) => whole(t["conferenceRank"]) },
        ],
        teams.filter((t) => text(t["division"]) === division),
      ),
    ),
    notes: credits(data),
  });
};
