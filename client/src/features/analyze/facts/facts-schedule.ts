/**
 * The schedule reads as facts: the market slate, the NFL's and another
 * league's schedule, the featured game, today's games by league, one game,
 * and a team's latest results. Scores put the away side first, as the
 * columns do. Pure.
 */
import { arr, count, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import {
  card,
  pairs,
  rowsOf,
  MAX_FACT_ROWS,
  table,
  type ColumnSpec,
  type FactAdapter,
} from "./fact-card.ts";
import {
  calendarDay,
  chance,
  counted,
  easternDay,
  easternTime,
  gameLine,
  kickoff,
  readerNote,
  score,
  statusWords,
  text,
} from "./fact-words.ts";

interface Game {
  start: string | null;
  away: string;
  home: string;
  status: string | null;
  score: string | null;
  row: Rec;
}

const started = (status: unknown): boolean => status === "final" || status === "in_progress";

/** A game row, with its sides and start already worded; null without two sides. */
function gameOf(row: Rec, away: string | null, home: string | null, start: string | null) {
  if (away === null || home === null) return null;
  const game: Game = {
    start,
    away,
    home,
    status: statusWords(row["status"]),
    score: started(row["status"]) ? score(row["awayScore"], row["homeScore"]) : null,
    row,
  };
  return game;
}

const GAME_COLUMNS: readonly ColumnSpec<Game>[] = [
  { label: "Start (Eastern)", cell: (g) => g.start?.replace(/ ET$/, "") ?? null },
  { label: "Away", cell: (g) => g.away },
  { label: "Home", cell: (g) => g.home },
  { label: "Status", cell: (g) => g.status },
  { label: "Score (away–home)", numeric: true, cell: (g) => g.score },
];

const join = (parts: readonly (string | null)[], by = ", "): string | null =>
  parts.filter((p) => p !== null).join(by) || null;

// ── the market slate ────────────────────────────────────────────────────────

const teamName = (v: unknown): string | null => text(rec(v)?.["name"]);

/** The slate's probability with what it is: Mantua's own market, or the opening line. */
function slateChance(e: Rec): string | null {
  if (e["status"] === "final") return null;
  const prices = rec(e["marketPrices"]);
  const home = chance(prices?.["homeBps"]);
  if (home !== null) {
    const sides = join([
      `home ${home}`,
      prefixed("draw", chance(prices?.["drawBps"])),
      prefixed("away", chance(prices?.["awayBps"])),
    ]);
    return `Mantua market price: ${sides ?? ""}`;
  }
  const single = chance(e["homeWinProbabilityBps"]);
  if (single === null) return null;
  return `${e["liveOdds"] === true ? "Mantua market price" : "Opening line"}: home ${single}`;
}
const prefixed = (word: string, value: string | null): string | null =>
  value === null ? null : `${word} ${value}`;

/** `get_sports_slate` → one table per league. */
export const sportsSlate: FactAdapter = (data) => {
  const slates = rowsOf(data["slates"], (s) => {
    const league = str(s["league"])?.toUpperCase();
    const games = rowsOf(s["events"], (e) => {
      const at = num(e["startsAt"]);
      const start =
        kickoff(e["kickoffEastern"]) ??
        (at === null || Math.abs(at) > 1e11
          ? null
          : easternTime(new Date(at * 1000).toISOString()));
      return gameOf(e, teamName(e["away"]), teamName(e["home"]), start);
    });
    return league === undefined || games === null ? null : { league, games, slate: s };
  });
  if (slates === null) return null;
  const asOf = (s: Rec): string | null => {
    const ms = num(s["dataAsOf"]);
    return ms === null || Math.abs(ms) > 1e14 ? null : easternTime(new Date(ms).toISOString());
  };
  return card("Games and market prices", {
    facts: slates.every((s) => s.games.length === 0)
      ? ["No games are on the board right now."]
      : [],
    tables: slates.flatMap(({ league, games }) =>
      table(
        league,
        [...GAME_COLUMNS, { label: "Chance to win", cell: (g) => slateChance(g.row) }],
        games,
      ),
    ),
    notes: slates.flatMap(({ league, slate }) =>
      slate["delayed"] === true
        ? [
            `${league} data is delayed${asOf(slate) === null ? "" : `: as of ${asOf(slate) ?? ""}`}.`,
          ]
        : [],
    ),
  });
};

// ── schedules ───────────────────────────────────────────────────────────────

const range = (data: Rec): string | null => {
  const from = calendarDay(data["from"]);
  const to = calendarDay(data["to"]);
  return from === null || to === null
    ? null
    : from === to
      ? `Games on ${from}.`
      : `Games from ${from} to ${to}.`;
};
const NARROW = "Name a team or a shorter range of dates to see the rest.";

/**
 * A long schedule is cut around the next game to be played, with a few
 * results before it, so a whole-season read does not show week one only.
 */
function aroundNext(games: readonly Game[]): Game[] {
  if (games.length <= MAX_FACT_ROWS) return [...games];
  const next = games.findIndex((g) => g.row["status"] !== "final");
  const last = games.length - MAX_FACT_ROWS;
  const from = next === -1 ? last : Math.min(Math.max(next - 5, 0), last);
  return games.slice(from, from + MAX_FACT_ROWS);
}

/** `get_nfl_schedule` → the games asked for. */
export const nflSchedule: FactAdapter = (data) => {
  const games = rowsOf(data["games"], (g) =>
    gameOf(g, text(g["away"]), text(g["home"]), kickoff(g["kickoffEastern"])),
  );
  if (games === null) return null;
  const shown = aroundNext(games);
  const more = games.length - shown.length;
  return card("NFL schedule", {
    facts: games.length === 0 ? ["No games match these dates."] : [],
    tables: table("Games", GAME_COLUMNS, shown, { more }),
    notes: [range(data), more > 0 ? NARROW : null],
  });
};

const ranked = (name: string | null, rank: unknown): string | null =>
  name === null ? null : count(rank) === null ? name : `#${String(count(rank))} ${name}`;

/** "Home 61%, draw 20%, away 19% (DraftKings)": percentages as the tool gives them. */
function bookLine(v: unknown): string | null {
  const l = rec(v);
  const side = (key: string): string | null => {
    const n = num(l?.[key]);
    return n === null || n < 0 || n > 100 ? null : `${key} ${String(n)}%`;
  };
  const sides = join([side("home"), side("draw"), side("away")]);
  const book = text(l?.["book"]);
  return sides === null ? null : `${sides}${book === null ? "" : ` (${book})`}`;
}

/** What else is known about a scheduled or finished game. */
function gameDetails(g: Rec): string | null {
  const shootout = score(g["awayShootout"], g["homeShootout"]);
  const venue = text(g["venue"]);
  const moved = kickoff(g["previousStartEastern"]);
  return join(
    [
      text(g["event"]),
      text(g["liveDetail"]),
      text(g["finalDetail"]),
      shootout === null ? null : `penalties ${shootout}`,
      g["neutralSite"] === true ? `neutral site${venue === null ? "" : `: ${venue}`}` : null,
      moved === null ? null : `moved from ${moved}`,
      g["backOn"] === true ? "back on after a postponement" : null,
      prefixed("on", text(g["shownOn"])),
    ],
    "; ",
  );
}

/** `get_league_schedule` → another league's games, with the sportsbook's line where stored. */
export const leagueSchedule: FactAdapter = (data) => {
  const name = text(data["leagueName"]);
  const games = rowsOf(data["games"], (g) =>
    gameOf(
      g,
      ranked(text(g["away"]), g["awayRank"]),
      ranked(text(g["home"]), g["homeRank"]),
      kickoff(g["startEastern"]),
    ),
  );
  if (name === null || games === null) return null;
  const opens = kickoff(data["nextSeasonStartEastern"]);
  const conferences = arr(data["conferences"]).flatMap((c) => text(c) ?? []);
  return card(`${name} schedule`, {
    facts: games.length === 0 ? ["No games match these dates."] : [],
    pairs: pairs([
      ["Conference", conferences.join(", ") || null],
      ["Next game", games.length === 0 ? kickoff(data["nextGameEastern"]) : null],
      [
        "Next season opens",
        opens === null || data["nextSeasonDateConfirmed"] === true
          ? opens
          : `${opens} (not confirmed by the league)`,
      ],
    ]),
    tables: table(
      "Games",
      [
        ...GAME_COLUMNS,
        { label: "Sportsbook line", cell: (g) => bookLine(g.row["bookLine"]) },
        { label: "Details", cell: (g) => gameDetails(g.row) },
      ],
      games,
    ),
    notes: [
      range(data),
      games.some((g) => bookLine(g.row["bookLine"]) !== null)
        ? "The line is the sportsbook's chance for each side, vig removed. It is not Mantua's forecast."
        : null,
      data["truncated"] === true ? `More games match than are shown. ${NARROW}` : null,
    ],
  });
};

// ── the day ─────────────────────────────────────────────────────────────────

/** `get_featured_matchup` → the one game and why it was chosen. */
export const featuredMatchup: FactAdapter = (data) => {
  if (data["featured"] === null) {
    return card("Featured matchup", {
      facts: [readerNote(data["note"]) ?? "There is no game left to feature today."],
    });
  }
  const f = rec(data["featured"]);
  const home = rec(f?.["home"]);
  const away = rec(f?.["away"]);
  const h = ranked(text(home?.["team"]), home?.["rank"]);
  const a = ranked(text(away?.["team"]), away?.["rank"]);
  if (f === null || h === null || a === null) return null;
  const why = arr(f["why"]).flatMap((w) => text(w) ?? []);
  return card(`Featured matchup: ${a} at ${h}`, {
    pairs: pairs([
      ["League", text(f["league"])],
      ["Start", kickoff(f["startEastern"])],
      ["Status", join([statusWords(f["status"]), text(f["liveDetail"])])],
      ["Score (away–home)", score(away?.["score"], home?.["score"])],
      [`${a} record`, text(away?.["record"])],
      [`${h} record`, text(home?.["record"])],
      ["Event", text(f["event"])],
      ["TV", text(f["shownOn"])],
      ["Site", f["neutralSite"] === true ? "Neutral site" : null],
      ["Why this game", why.join(", ") || null],
      ["Mantua market", f["hasMarket"] === true ? "Yes" : "None"],
    ]),
  });
};

/** `get_today_across_leagues` → a count of games per league. */
export const todayAcrossLeagues: FactAdapter = (data) => {
  const rows = rowsOf(data["leagues"], (l) => {
    const league = text(l["league"]);
    return league === null || count(l["games"]) === null ? null : { league, l };
  });
  if (rows === null) return null;
  type Row = (typeof rows)[number];
  const n = (key: string) => (r: Row) => count(r.l[key])?.toString() ?? null;
  return card("Today's games by league", {
    facts:
      rows.length === 0
        ? [readerNote(data["note"]) ?? "No league Mantua covers has a game today."]
        : [],
    tables: table<Row>(
      "Leagues",
      [
        { label: "League", cell: (r) => r.league },
        { label: "Games", numeric: true, cell: n("games") },
        { label: "In play", numeric: true, cell: n("live") },
        { label: "Finished", numeric: true, cell: n("finished") },
        { label: "Next start", cell: (r) => kickoff(r.l["nextStartEastern"]) },
        { label: "Mantua markets", cell: (r) => (r.l["hasMarkets"] === true ? "Yes" : "No") },
      ],
      rows,
    ),
    notes: ["Today on the Eastern calendar."],
  });
};

// ── one game, and a team's results ──────────────────────────────────────────

/** Mantua's markets on a game: the side, whether it is open, and the opening price. */
function marketsOf(v: unknown) {
  const rows =
    rowsOf(v, (m) => {
      const side = text(m["outcomeLabel"]);
      const p = num(m["openingProbability"]);
      return side === null
        ? null
        : { side, state: statusWords(m["state"]), opening: p === null ? null : chance(p * 10_000) };
    }) ?? [];
  return table(
    "Mantua markets",
    [
      { label: "Market", cell: (m) => m.side },
      { label: "State", cell: (m) => m.state },
      { label: "Opening price", numeric: true, cell: (m) => m.opening },
    ],
    rows,
  );
}

/** `get_game` → the game, Mantua's markets on it and the games near it. */
export const oneGame: FactAdapter = (data) => {
  const g = rec(data["game"]);
  const home = text(g?.["homeTeam"]);
  const away = text(g?.["awayTeam"]);
  if (g === null || home === null || away === null) return null;
  const markets = marketsOf(data["markets"]);
  return card(`${away} at ${home}`, {
    pairs: pairs([
      ["Start", kickoff(g["kickoffEastern"]) ?? easternTime(g["startsAt"])],
      ["Status", statusWords(g["status"])],
      ["Score (away–home)", started(g["status"]) ? score(g["awayScore"], g["homeScore"]) : null],
      ["Season", statusWords(g["seasonType"])],
    ]),
    tables: markets,
    facts: arr(data["otherGamesInWindow"]).flatMap((o) => {
      const line = gameLine(o);
      return line === null ? [] : [`Also near that date: ${line}.`];
    }),
    notes: [markets.length === 0 ? "Mantua has no market on this game yet." : null],
  });
};

const RESULT: Readonly<Partial<Record<string, string>>> = { W: "Won", L: "Lost", T: "Tied" };

/** `get_recent_games` → the team's latest results, its own score first. */
export const recentGames: FactAdapter = (data) => {
  const team = text(rec(data["team"])?.["name"]);
  const games = rowsOf(data["games"], (g) => {
    const opponent = text(g["opponent"]);
    const home = g["teamSide"] === "home";
    return opponent === null
      ? null
      : {
          g,
          opponent: `${home ? "vs" : "at"} ${opponent}`,
          score: home
            ? score(g["homeScore"], g["awayScore"])
            : score(g["awayScore"], g["homeScore"]),
        };
  });
  if (team === null || games === null) return null;
  return card(`${team}: latest results`, {
    facts: games.length === 0 ? ["No finished games are on record for this team yet."] : [],
    tables: table(
      counted(games.length, "game"),
      [
        { label: "Date", cell: (r) => easternDay(r.g["startsAt"]) },
        { label: "Opponent", cell: (r) => r.opponent },
        { label: "Result", cell: (r) => RESULT[str(r.g["result"]) ?? ""] ?? null },
        { label: `Score (${team} first)`, numeric: true, cell: (r) => r.score },
        { label: "Season", cell: (r) => statusWords(r.g["seasonType"]) },
      ],
      games,
    ),
    notes: games.length === 0 ? [] : ["Preseason games are not counted."],
  });
};
