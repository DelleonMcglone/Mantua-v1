/**
 * One game's own facts: its live state, its plays and the weather where it
 * is played. The scoreboard chart already draws the score, the quarters and
 * five box-score lines, so with it on the page the card adds only what it
 * leaves out. Pure.
 */
import { count, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { BOX_KEYS } from "../../visualizations/live-box.ts";
import { card, pairs, rowsOf, table, type FactAdapter, type FactTable } from "./fact-card.ts";
import {
  calendarDay,
  easternTime,
  score,
  statusWords,
  teamCode,
  text,
  words,
} from "./fact-words.ts";

/** "Q3", "OT", "OT2". */
const quarter = (v: unknown): string | null => {
  const p = count(v);
  if (p === null || p === 0) return null;
  return p <= 4 ? `Q${String(p)}` : p === 5 ? "OT" : `OT${String(p - 4)}`;
};

/** Totals whose value is a pair. */
const PAIRED: Readonly<Partial<Record<string, string>>> = {
  completionsAttempts: "Completions–attempts",
  sacksYardsLost: "Sacks–yards lost",
  penaltiesYards: "Penalties–yards",
};
const total = (v: unknown): string | null => text(v) ?? num(v)?.toString() ?? null;

/** Both teams' totals, without the lines a chart above already draws. */
function totals(data: Rec, away: string, home: string, charted: boolean): FactTable[] {
  const t = rec(data["teamTotals"]);
  const h = rec(t?.["home"]);
  const a = rec(t?.["away"]);
  const keys = [...new Set([...Object.keys(a ?? {}), ...Object.keys(h ?? {})])].filter(
    (k) => k !== "team" && !(charted && BOX_KEYS.has(k)),
  );
  return table(
    charted ? "More team totals, whole game so far" : "Team totals, whole game so far",
    [
      { label: "Total", cell: (k) => PAIRED[k] ?? words(k) },
      { label: away, numeric: true, cell: (k) => total(a?.[k]) },
      { label: home, numeric: true, cell: (k) => total(h?.[k]) },
    ],
    keys.filter((k) => total(a?.[k]) !== null || total(h?.[k]) !== null),
    { collapsed: charted },
  );
}

const sides = (data: Rec) => {
  const game = rec(data["game"]);
  const home = text(game?.["homeTeam"]);
  const away = text(game?.["awayTeam"]);
  return game === null || home === null || away === null ? null : { game, home, away };
};
const asOf = (v: unknown, what: string): string | null => {
  const at = easternTime(v);
  return at === null ? null : `${what} as of ${at}.`;
};

/** `get_live_game_state` → the score, the clock and the team totals. */
export const liveState: FactAdapter = (data, { charted }) => {
  const s = sides(data);
  if (s === null) return null;
  const box = totals(data, s.away, s.home, charted);
  if (charted && box.length === 0) return "covered";
  const now = rec(data["score"]);
  return card(`${s.away} at ${s.home}: in play`, {
    pairs: charted
      ? []
      : pairs([
          ["Score (away–home)", score(now?.["away"], now?.["home"])],
          ["Period", quarter(data["period"]) ?? "Not known yet"],
          ["Clock", text(data["clock"])],
          ["Ball", teamCode(data["possession"])],
        ]),
    tables: box,
    notes: [
      asOf(data["scoreAsOf"], "Score"),
      asOf(rec(data["teamTotals"])?.["asOf"], "Team totals"),
    ],
  });
};

/** `get_play_by_play` → the quarters, the scores and turnovers, the drives and the plays. */
export const playByPlay: FactAdapter = (data, { charted }) => {
  const s = sides(data);
  const plays = rowsOf(data["plays"], (p) => (text(p["description"]) === null ? null : p));
  if (s === null || plays === null) return null;
  const quarters =
    rowsOf(data["quarters"], (q) => (quarter(q["period"]) === null ? null : q)) ?? [];
  const drives = rowsOf(data["drives"], (d) => (rec(d["lastPlay"]) === null ? null : d)) ?? [];
  const when = { label: "Quarter", cell: (p: Rec) => quarter(p["period"]) };
  const clock = { label: "Clock", cell: (p: Rec) => text(p["clock"]) };
  const team = { label: "Team", cell: (p: Rec) => teamCode(p["team"]) };
  const what = { label: "Play", cell: (p: Rec) => text(p["description"]) };
  const after = {
    label: "Score (away–home)",
    numeric: true,
    cell: (p: Rec) => score(p["awayScore"], p["homeScore"]),
  };
  const only = quarter(data["period"]);
  const order = data["order"] === "oldest first" ? "first to last" : "latest first";
  return card(`${s.away} at ${s.home}: plays${only === null ? "" : ` in ${only}`}`, {
    pairs: pairs([
      ["Status", statusWords(s.game["status"])],
      ["Score (away–home)", score(s.game["awayScore"], s.game["homeScore"])],
    ]),
    tables: [
      ...(charted
        ? []
        : table<Rec>(
            "Points by quarter",
            [
              when,
              {
                label: s.away,
                numeric: true,
                cell: (q) => count(rec(q["pointsInPeriod"])?.["away"])?.toString() ?? null,
              },
              {
                label: s.home,
                numeric: true,
                cell: (q) => count(rec(q["pointsInPeriod"])?.["home"])?.toString() ?? null,
              },
              { label: "State", cell: (q) => (q["inProgress"] === true ? "Being played" : null) },
            ],
            quarters,
          )),
      ...table<Rec>(
        "Scores and turnovers",
        [when, clock, team, { label: "Kind", cell: (p) => words(p["kind"]) }, what, after],
        rowsOf(data["keyPlays"], (p) => p) ?? [],
      ),
      ...table<Rec>(
        "Drives",
        [
          { label: "Team", cell: (d) => teamCode(d["team"]) },
          {
            label: "Started",
            cell: (d) =>
              [quarter(d["startPeriod"]), text(d["startClock"])]
                .filter((x) => x !== null)
                .join(" ") || null,
          },
          { label: "From", cell: (d) => text(d["startFieldPosition"]) },
          { label: "Plays", numeric: true, cell: (d) => count(d["plays"])?.toString() ?? null },
          { label: "Scored", cell: (d) => (d["scored"] === true ? "Yes" : "No") },
          { label: "Last play", cell: (d) => text(rec(d["lastPlay"])?.["description"]) },
        ],
        drives,
        { collapsed: true },
      ),
      ...table<Rec>(`Plays, ${order}`, [when, clock, team, what, after], plays, {
        // A question about one quarter is a question about its plays.
        collapsed: only === null,
        more: Math.max(
          0,
          (count(data["playsInPeriod"]) ?? count(data["playsStored"]) ?? 0) - plays.length,
        ),
      }),
      ...totals(data, s.away, s.home, charted),
    ],
    notes: [
      asOf(data["scoreAsOf"], "Score"),
      asOf(rec(data["teamTotals"])?.["asOf"], "Team totals"),
    ],
  });
};

/** `get_stadium_weather` → the forecast, indoors, or that there is none. */
export const stadiumWeather: FactAdapter = (data) => {
  const team = text(data["team"]);
  const said = text(data["text"]);
  const status = str(data["status"]);
  if (team === null || !["forecast", "indoors", "not_available"].includes(status ?? ""))
    return null;
  const fallback =
    status === "indoors"
      ? "The game is played indoors."
      : status === "not_available"
        ? "No forecast is available for this date."
        : null;
  if (said === null && fallback === null) return null;
  return card(`Weather: ${team}`, {
    facts: [said ?? fallback ?? ""],
    pairs: pairs([
      ["Date", calendarDay(data["date"])],
      ["Stadium", text(data["venue"])],
      ["Source", text(data["source"])],
    ]),
  });
};
