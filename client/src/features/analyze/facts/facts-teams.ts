/**
 * The team reads as facts: standings (the NFL's and another league's), a
 * team's record and season figures, meetings between two teams, and the
 * injury report. Every record is the tool's own; none is worked out here.
 * Pure.
 */
import { arr, count, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { card, pairs, rowsOf, table, type ColumnSpec, type FactAdapter } from "./fact-card.ts";
import {
  calendarDay,
  counted,
  easternDay,
  easternTime,
  kickoff,
  score,
  statusWords,
  text,
  winLoss,
  words,
} from "./fact-words.ts";

const whole = (v: unknown): string | null => count(v)?.toString() ?? null;

// ── standings ───────────────────────────────────────────────────────────────

interface Placed {
  team: string;
  r: Rec;
}
const placed = (r: Rec): Placed | null => {
  const team = text(r["team"]);
  return team === null ? null : { team, r };
};
const figure = (label: string, key: string): ColumnSpec<Placed> => ({
  label,
  numeric: true,
  cell: ({ r }) => whole(r[key]),
});
const wording = (label: string, key: string): ColumnSpec<Placed> => ({
  label,
  numeric: true,
  cell: ({ r }) => text(r[key]),
});

/** `get_league_standings` → each table asked for, or the names to ask for. */
export const leagueStandings: FactAdapter = (data) => {
  const name = text(data["leagueName"]);
  const groups = rowsOf(data["groups"], (g) => {
    const heading = text(g["name"]);
    const rows = rowsOf(g["rows"], placed);
    return heading === null || rows === null
      ? null
      : { heading, rows, poll: g["kind"] === "ranking" };
  });
  if (name === null || groups === null) return null;
  const shown = new Set(groups.map((g) => g.heading));
  const others = arr(data["groupNames"]).flatMap((n) => {
    const s = text(n);
    return s === null || shown.has(s) ? [] : [s];
  });
  const updated = kickoff(data["updatedEastern"]);
  return card(`${name} standings`, {
    facts: groups.length === 0 ? ["No table was picked. Ask for one of the tables below."] : [],
    pairs: pairs([
      ["Season", text(data["season"])],
      ["Updated", updated],
    ]),
    tables: groups.flatMap(({ heading, rows, poll }) => {
      // The record says it when the feed gives no separate wins and losses.
      const split = rows.every(({ r }) => count(r["wins"]) !== null && count(r["losses"]) !== null);
      return table(
        heading,
        [
          { label: "Team", cell: (p) => p.team },
          figure("Place", "rank"),
          ...(poll
            ? [
                {
                  label: "Last poll",
                  numeric: true,
                  cell: ({ r }: Placed) =>
                    r["previousRank"] === null ? "Unranked" : whole(r["previousRank"]),
                },
              ]
            : []),
          ...(split
            ? [figure("Won", "wins"), figure("Lost", "losses"), figure("Drawn", "ties")]
            : [wording("Record", "record")]),
          figure("Overtime losses", "otLosses"),
          figure("Played", "played"),
          figure("Points", "points"),
          wording("Win rate", "pct"),
          wording("Games behind", "gamesBehind"),
          wording("Difference", "diff"),
          wording("Streak", "streak"),
          { label: "Division", cell: ({ r }) => text(r["division"]) },
          wording("Behind in division", "divisionGamesBehind"),
        ],
        rows,
      );
    }),
    notes: [
      others.length > 0 ? `Other tables: ${others.join(", ")}.` : null,
      data["truncated"] === true ? "More teams are stored than are shown. Name a table." : null,
    ],
  });
};

/** `get_standings` → one table per league the tool returned. */
export const nflStandings: FactAdapter = (data) => {
  const leagues = rowsOf(data["leagues"], (l) => {
    const league = str(l["league"])?.toUpperCase();
    const rows = rowsOf(l["standings"], placed);
    return league === undefined || rows === null ? null : { league, rows, l };
  });
  if (leagues === null) return null;
  const filled = leagues.filter((x) => x.rows.length > 0);
  return card("Standings", {
    facts: filled.length === 0 ? ["No standings are on record yet."] : [],
    tables: filled.flatMap(({ league, rows, l }) =>
      table(
        [league, text(l["season"]), words(l["seasonType"])?.toLowerCase()]
          .filter((x) => x != null)
          .join(" "),
        [
          { label: "Team", cell: (p) => p.team },
          { label: "Record", numeric: true, cell: ({ r }) => winLoss(r) },
          figure("Division place", "divisionRank"),
          figure("Conference place", "conferenceRank"),
          figure("Points for", "pointsFor"),
          figure("Points against", "pointsAgainst"),
          wording("Streak", "streak"),
          wording("Home", "homeRecord"),
          wording("Away", "awayRecord"),
        ],
        rows,
      ),
    ),
    notes: filled.map(({ league, l }) => {
      const at = easternTime(l["asOf"]);
      return l["source"] === "derived"
        ? `${league}: counted from finished games, not the official table.`
        : at === null
          ? null
          : `${league}: official standings, updated ${at}.`;
    }),
  });
};

// ── one team ────────────────────────────────────────────────────────────────

/** `get_team_stats` → the record and every season figure stored. */
export const teamStats: FactAdapter = (data) => {
  const team = text(rec(data["team"])?.["name"]);
  if (team === null) return null;
  const official = rec(data["record"]);
  const record = official ?? rec(data["derivedRecord"]);
  const diff = rec(data["pointDifferential"]);
  const stats = Object.entries(rec(rec(data["detailedStats"])?.["stats"]) ?? {}).flatMap(
    ([key, value]) => {
      const label = words(key);
      const n = num(value);
      return label === null || n === null ? [] : [{ label, value: String(+n.toFixed(2)) }];
    },
  );
  return card(`${team}: season record`, {
    facts: record === null ? ["No finished games are on record for this team yet."] : [],
    pairs: pairs([
      [
        "Season",
        [text(record?.["season"]), words(record?.["seasonType"])?.toLowerCase()]
          .filter((x) => x != null)
          .join(" ") || null,
      ],
      ["Record", winLoss(record)],
      ["Division place", whole(record?.["divisionRank"])],
      ["Conference place", whole(record?.["conferenceRank"])],
      ["Points for", whole(record?.["pointsFor"])],
      ["Points against", whole(record?.["pointsAgainst"])],
      ["Point difference", text(diff?.["text"])],
      ["Streak", text(record?.["streak"])],
      ["Home record", text(record?.["homeRecord"])],
      ["Away record", text(record?.["awayRecord"])],
    ]),
    tables: table(
      "Season figures",
      [
        { label: "Figure", cell: (s) => s.label },
        { label: "Value", numeric: true, cell: (s) => s.value },
      ],
      stats,
    ),
    notes: [
      record === null
        ? null
        : official === null
          ? "Counted from this season's finished regular season games."
          : `Official standings${easternTime(official["updatedAt"]) === null ? "" : `, updated ${easternTime(official["updatedAt"]) ?? ""}`}.`,
    ],
  });
};

/** `get_player_injury_status` → a player's or a team's open reports. */
export const injuryStatus: FactAdapter = (data) => {
  const player = rec(data["player"]);
  const who = text(player?.["name"]) ?? text(rec(data["team"])?.["name"]);
  const rows = rowsOf(data["openInjuries"], (r) =>
    str(r["status"]) === null && text(r["player"]) === null ? null : r,
  );
  if (who === null || rows === null) return null;
  const note = str(data["note"]) ?? "";
  const dropped = count(data["droppedByRosterCheck"]) ?? 0;
  const none = /withheld/i.test(note)
    ? "The injury report is held back: the team's roster could not be read, so no name could be checked."
    : /not evidence/i.test(note)
      ? "Mantua has no injury data right now. This does not mean that nobody is hurt."
      : "No open injury reports.";
  return card(`${who}: injuries`, {
    facts: rows.length === 0 ? [none] : [],
    pairs: pairs([
      ["Team", text(player?.["team"])],
      ["Position", text(player?.["position"])],
      ["Roster status", words(player?.["rosterStatus"])],
    ]),
    tables: table<Rec>(
      "Open reports",
      [
        { label: "Player", cell: (r) => text(r["player"]) ?? "Name not given" },
        { label: "Position", cell: (r) => text(r["position"]) },
        {
          label: "Status",
          cell: (r) => (r["status"] === "ir" ? "Injured reserve" : words(r["status"])),
        },
        { label: "Report", cell: (r) => text(r["description"]) },
        {
          label: "Last update",
          cell: (r) => easternDay(r["providerUpdatedAt"]) ?? easternDay(r["reportedAt"]),
        },
      ],
      rows,
    ),
    notes: [
      dropped > 0
        ? `${counted(dropped, "report")} left out: the player is not on the team's current roster.`
        : null,
    ],
  });
};

// ── two teams ───────────────────────────────────────────────────────────────

/** `get_head_to_head` → the record between two teams and the meetings on file. */
export const headToHead: FactAdapter = (data) => {
  const [a, b] = arr(data["teams"]).map((t) => str(rec(t)?.["name"]));
  const games = rowsOf(data["games"], (g) => {
    const home = text(g["homeTeam"]);
    const away = text(g["awayTeam"]);
    return home === null || away === null ? null : { home, away, g };
  });
  if (!a || !b || games === null) return null;
  const history = rec(data["history"]);
  const total = rec(history?.["record"]);
  const since = whole(history?.["fromSeason"]);
  const won = (r: Rec | null): string | null => {
    const x = count(r?.[a]);
    const y = count(r?.[b]);
    const ties = count(r?.["ties"]) ?? 0;
    return x === null || y === null
      ? null
      : `${a} ${String(x)}, ${b} ${String(y)}${ties > 0 ? `, ${String(ties)} tied` : ""}`;
  };
  const last =
    rowsOf(history?.["lastMeetings"], (m) => (calendarDay(m["date"]) === null ? null : m)) ?? [];
  const empty = games.length === 0 && total === null;
  return card(`${a} and ${b}: past meetings`, {
    facts: empty ? ["No finished meetings between these teams are on record."] : [],
    pairs: pairs([
      [since === null ? "All meetings on file" : `Meetings won since ${since}`, won(total)],
      ["Meetings on file", whole(total?.["meetings"])],
      ["Won, in the games listed", won(rec(data["summary"]))],
    ]),
    tables: [
      ...table(
        "Games in Mantua's results",
        [
          { label: "Date", cell: ({ g }) => easternDay(g["startsAt"]) },
          { label: "Away", cell: (r) => r.away },
          { label: "Home", cell: (r) => r.home },
          {
            label: "Score (away–home)",
            numeric: true,
            cell: ({ g }) => score(g["awayScore"], g["homeScore"]),
          },
          { label: "Season", cell: ({ g }) => statusWords(g["seasonType"]) },
        ],
        games,
      ),
      ...table<Rec>(
        "Last meetings on file",
        [
          { label: "Date", cell: (m) => calendarDay(m["date"]) },
          { label: "Home", cell: (m) => text(m["home"]) },
          { label: a, numeric: true, cell: (m) => whole(m[a]) },
          { label: b, numeric: true, cell: (m) => whole(m[b]) },
          { label: "Playoff", cell: (m) => (m["playoff"] === true ? "Yes" : null) },
        ],
        last,
      ),
    ],
    notes: empty ? [] : ["Preseason games are not counted."],
  });
};

// ── one player ──────────────────────────────────────────────────────────────

/** `get_player_stats` → who the player is and every season figure stored. */
export const playerStats: FactAdapter = (data) => {
  const player = rec(data["player"]);
  const name = text(player?.["name"]);
  if (name === null) return null;
  const seasons = Object.entries(rec(rec(data["stats"])?.["seasons"]) ?? {}).flatMap(
    ([season, raw]) => {
      const rows = Object.entries(rec(raw) ?? {}).flatMap(([key, value]) => {
        const label = words(key);
        const n = num(value);
        return label === null || n === null ? [] : [{ label, value: String(+n.toFixed(2)) }];
      });
      return rows.length === 0 ? [] : [{ season, rows }];
    },
  );
  return card(name, {
    facts: seasons.length === 0 ? ["Mantua has no season figures for this player."] : [],
    pairs: pairs([
      ["Team", text(player?.["team"])],
      ["Position", text(player?.["position"])],
      ["Number", whole(player?.["jerseyNumber"]) ?? text(player?.["jerseyNumber"])],
      ["Roster status", words(player?.["rosterStatus"])],
    ]),
    tables: seasons.flatMap(({ season, rows }) =>
      table(
        `${season} season`,
        [
          { label: "Figure", cell: (s) => s.label },
          { label: "Value", numeric: true, cell: (s) => s.value },
        ],
        rows,
      ),
    ),
  });
};
