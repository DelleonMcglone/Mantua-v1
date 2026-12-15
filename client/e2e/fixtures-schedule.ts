/**
 * Answers for the schedule leagues (the leagues with games and no market):
 * `GET /api/sports/leagues` and `GET /api/sports/slate?league=<id>`. Dates
 * are relative to the run, so the pages open on a day that has games.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The feed day the run is in, and the ones around it. */
function days(now: number): { yesterday: number; today: number; tomorrow: number } {
  const today = Math.floor(now / HOUR) * HOUR - 6 * HOUR;
  return { yesterday: today - DAY, today, tomorrow: today + DAY };
}

interface Row {
  leagueId: string;
  sportId: string;
  group: string | null;
  displayName: string;
  navigationType: "week" | "date" | "round";
  seasonStatus: string;
  nextGameAt?: string | null;
  nextSeason?: string | null;
  nextSeasonStartDate?: string | null;
  dateConfirmed?: boolean;
  calendar?: unknown;
}

function league(row: Row, now: number) {
  return {
    dataProvider: "espn",
    marketsEnabled: false,
    currentSeason: "2026-27",
    seasonStartDate: null,
    seasonEndDate: null,
    nextGameAt: null,
    nextSeason: null,
    nextSeasonStartDate: null,
    dateConfirmed: false,
    dateSource: null,
    lastUpdated: new Date(now - 2 * HOUR).toISOString(),
    ...row,
  };
}

export function scheduleLeagues(only: string | null) {
  const now = Date.now();
  const d = days(now);
  const dayCalendar = { kind: "days", days: [d.yesterday, d.today, d.tomorrow] };
  const daily = (leagueId: string, sportId: string, displayName: string, group: string | null) =>
    league(
      {
        leagueId,
        sportId,
        group,
        displayName,
        navigationType: "date",
        seasonStatus: "ACTIVE",
        calendar: dayCalendar,
      },
      now,
    );
  const all = [
    league(
      {
        leagueId: "nfl",
        sportId: "football",
        group: null,
        displayName: "NFL",
        navigationType: "week",
        seasonStatus: "ACTIVE",
        calendar: { kind: "none" },
      },
      now,
    ),
    daily("nba", "basketball", "NBA", null),
    league(
      {
        leagueId: "wnba",
        sportId: "basketball",
        group: null,
        displayName: "WNBA",
        navigationType: "date",
        seasonStatus: "OFFSEASON",
        calendar: { kind: "none" },
      },
      now,
    ),
    league(
      {
        leagueId: "mlb",
        sportId: "baseball",
        group: null,
        displayName: "MLB",
        navigationType: "date",
        seasonStatus: "OFFSEASON",
        nextSeason: "2027",
        nextSeasonStartDate: "2027-03-25T17:05:00.000Z",
        calendar: { kind: "none" },
      },
      now,
    ),
    daily("nhl", "hockey", "NHL", null),
    league(
      {
        leagueId: "ncaaf",
        sportId: "football",
        group: null,
        displayName: "NCAAF",
        navigationType: "week",
        seasonStatus: "POSTSEASON",
        calendar: {
          kind: "sections",
          sections: [
            {
              label: "Regular Season",
              phase: "regular",
              startsAt: d.today - 21 * DAY,
              endsAt: d.today - 7 * DAY,
              entries: [
                { label: "Week 15", startsAt: d.today - 21 * DAY, endsAt: d.today - 14 * DAY },
                { label: "Week 16", startsAt: d.today - 14 * DAY, endsAt: d.today - 7 * DAY },
              ],
            },
            {
              label: "Postseason",
              phase: "postseason",
              startsAt: d.today - 7 * DAY,
              endsAt: d.today + 21 * DAY,
              entries: [
                { label: "Bowls", startsAt: d.today - 7 * DAY, endsAt: d.today + 21 * DAY },
              ],
            },
          ],
        },
      },
      now,
    ),
    daily("ncaam", "basketball", "NCAA Men's Basketball", "ncaab"),
    daily("ncaaw", "basketball", "NCAA Women's Basketball", "ncaab"),
    league(
      {
        leagueId: "mls",
        sportId: "soccer",
        group: "soccer",
        displayName: "MLS",
        navigationType: "date",
        seasonStatus: "OFFSEASON",
        nextSeason: "2027",
        nextSeasonStartDate: "2027-02-20T19:30:00.000Z",
        dateConfirmed: true,
        calendar: { kind: "none" },
      },
      now,
    ),
    daily("epl", "soccer", "Premier League", "soccer"),
    daily("laliga", "soccer", "La Liga", "soccer"),
    daily("bundesliga", "soccer", "Bundesliga", "soccer"),
    daily("seriea", "soccer", "Serie A", "soccer"),
    daily("ligue1", "soccer", "Ligue 1", "soccer"),
    daily("ligamx", "soccer", "Liga MX", "soccer"),
    league(
      {
        leagueId: "ucl",
        sportId: "soccer",
        group: "soccer",
        displayName: "Champions League",
        navigationType: "round",
        seasonStatus: "SEASON_BREAK",
        nextGameAt: new Date(d.today + 12 * DAY).toISOString(),
        calendar: {
          kind: "sections",
          sections: [
            {
              label: "UEFA Champions League",
              phase: null,
              startsAt: d.today - 60 * DAY,
              endsAt: d.today + 150 * DAY,
              entries: [
                { label: "League Phase", startsAt: d.today - 20 * DAY, endsAt: d.today + 5 * DAY },
                {
                  label: "Knockout Round Playoffs",
                  startsAt: d.today + 10 * DAY,
                  endsAt: d.today + 20 * DAY,
                },
              ],
            },
          ],
        },
      },
      now,
    ),
    daily("uel", "soccer", "Europa League", "soccer"),
  ];
  const leagues = only
    ? all.filter((l) => l.leagueId === only)
    : all.map((l) => ({ ...l, calendar: undefined }));
  return { leagues };
}

export const TEAMS: Partial<Record<string, [string, string][]>> = {
  nba: [
    ["Boston Celtics", "BOS"],
    ["New York Knicks", "NY"],
    ["Denver Nuggets", "DEN"],
    ["Miami Heat", "MIA"],
  ],
  nhl: [
    ["Ottawa Senators", "OTT"],
    ["Boston Bruins", "BOS"],
    ["Dallas Stars", "DAL"],
    ["Utah Mammoth", "UTA"],
  ],
  ncaaf: [
    ["Army Black Knights", "ARMY"],
    ["Navy Midshipmen", "NAVY"],
    ["Ohio Bobcats", "OHIO"],
    ["Toledo Rockets", "TOL"],
  ],
  ncaam: [
    ["Duke Blue Devils", "DUKE"],
    ["Kansas Jayhawks", "KU"],
    ["Gonzaga Bulldogs", "GONZ"],
    ["UCLA Bruins", "UCLA"],
  ],
  ncaaw: [
    ["UConn Huskies", "CONN"],
    ["South Carolina Gamecocks", "SC"],
    ["Iowa Hawkeyes", "IOWA"],
    ["LSU Tigers", "LSU"],
  ],
  epl: [
    ["Arsenal", "ARS"],
    ["AFC Bournemouth", "BOU"],
    ["Liverpool", "LIV"],
    ["Everton", "EVE"],
  ],
  ucl: [
    ["Real Madrid", "RMA"],
    ["Benfica", "SLB"],
    ["Bayern Munich", "BAY"],
    ["Celtic", "CEL"],
  ],
};

function team(leagueId: string, [name, abbreviation]: [string, string], i: number) {
  return { key: `${leagueId}:${String(900 + i)}`, name, abbreviation };
}

/** Two games on the run's day (one live, one upcoming) and one tomorrow. */
export function scheduleSlate(leagueId: string, teams?: [string, string][]) {
  const now = Date.now();
  const d = days(now);
  const t = TEAMS[leagueId] ?? teams;
  const events = t
    ? [
        {
          providerEventId: `${leagueId}-1`,
          startsAt: Math.floor((d.today + 5 * HOUR) / 1000),
          status: "in_progress",
          liveDetail: "End of 2nd",
          // College football's first game is a bowl.
          ...(leagueId === "ncaaf"
            ? { note: "Rose Bowl Game", broadcast: "ABC, ESPN", neutralSite: true }
            : {}),
          // College football's first game: the home side is ranked fourth.
          home: { ...team(leagueId, t[0], 0), ...(leagueId === "ncaaf" ? { rank: 4 } : {}) },
          away: team(leagueId, t[1], 1),
          homeScore: 54,
          awayScore: 49,
        },
        {
          providerEventId: `${leagueId}-2`,
          startsAt: Math.floor((d.today + 9 * HOUR) / 1000),
          status: "scheduled",
          // Hockey's second game has a day and no time announced yet.
          ...(leagueId === "nhl" ? { timeTbd: true } : {}),
          home: team(leagueId, t[2], 2),
          away: team(leagueId, t[3], 3),
        },
        {
          providerEventId: `${leagueId}-3`,
          startsAt: Math.floor((d.tomorrow + 9 * HOUR) / 1000),
          status: "scheduled",
          home: team(leagueId, t[1], 1),
          away: team(leagueId, t[2], 2),
          // Moved: it was first due a day earlier.
          scheduleChange: {
            kind: "rescheduled",
            previousStartsAt: Math.floor((d.today + 9 * HOUR) / 1000),
            detectedAt: Math.floor((now - 3 * HOUR) / 1000),
          },
        },
      ]
    : [];
  // Hockey played yesterday: one game went to a shootout, one ended in
  // regular time.
  if (leagueId === "nhl" && t) {
    const played = [
      {
        providerEventId: "nhl-y1",
        startsAt: Math.floor((d.yesterday + 9 * HOUR) / 1000),
        status: "final",
        finalDetail: "Final/SO",
        home: team(leagueId, t[0], 0),
        away: team(leagueId, t[3], 3),
        homeScore: 3,
        awayScore: 2,
      },
      {
        providerEventId: "nhl-y2",
        startsAt: Math.floor((d.yesterday + 10 * HOUR) / 1000),
        status: "final",
        home: team(leagueId, t[1], 1),
        away: team(leagueId, t[2], 2),
        homeScore: 1,
        awayScore: 4,
      },
    ];
    events.push(...played);
  }
  // Soccer yesterday: a tie settled by a penalty shootout, scored level
  // (the shootout is not in the score), as the feed sends cup ties.
  if (leagueId === "epl" && t) {
    const settled = [
      {
        providerEventId: "epl-y1",
        startsAt: Math.floor((d.yesterday + 9 * HOUR) / 1000),
        status: "final",
        finalDetail: "FT-Pens",
        home: team(leagueId, t[0], 0),
        away: team(leagueId, t[1], 1),
        homeScore: 2,
        awayScore: 2,
        homeShootout: 3,
        awayShootout: 4,
      },
    ];
    events.push(...settled);
  }
  // Men's college basketball has a long day: twelve more games after the
  // first two, enough for the page to offer its team search.
  if (leagueId === "ncaam") {
    for (let i = 0; i < 12; i++) {
      events.push({
        providerEventId: `ncaam-long-${String(i)}`,
        startsAt: Math.floor((d.today + 10 * HOUR) / 1000) + i * 60,
        status: "scheduled",
        // Two of them have a ranked side.
        home: {
          ...team(leagueId, [`State College ${String(i + 1)} Owls`, `SC${String(i + 1)}`], 20 + i),
          ...(i === 3 ? { rank: 7 } : {}),
        },
        away: {
          ...team(
            leagueId,
            [`Tech Institute ${String(i + 1)} Bears`, `TI${String(i + 1)}`],
            40 + i,
          ),
          ...(i === 8 ? { rank: 21 } : {}),
        },
      });
    }
  }
  return {
    leagues: {
      [leagueId]: {
        league: leagueId,
        provider: "canonical",
        delayed: false,
        fetchedAt: now,
        dataAsOf: now - 2 * HOUR,
        events,
      },
    },
  };
}

/** A game's facts: two results for the away side, none for the home side. */
export function scheduleGameFacts(leagueId: string, eventId: string) {
  const now = Date.now();
  return {
    league: leagueId,
    providerEventId: eventId,
    venue: "TD Garden",
    neutralSite: false,
    home: { recent: [] },
    away: {
      recent: [
        {
          date: new Date(now - 2 * DAY).toISOString(),
          opponent: "MIA",
          home: false,
          teamScore: 95,
          opponentScore: 101,
          outcome: "L",
          // Lost in overtime.
          finalDetail: "Final/OT",
        },
        {
          date: new Date(now - 4 * DAY).toISOString(),
          opponent: "DEN",
          home: true,
          teamScore: 110,
          opponentScore: 99,
          outcome: "W",
        },
      ],
    },
    meetings: [],
    resultsSince: new Date(now - 12 * DAY).toISOString(),
  };
}

/** The same facts with a stored season record for the away side. */
export function scheduleGameFactsWithRecord(leagueId: string, eventId: string) {
  const facts = scheduleGameFacts(leagueId, eventId);
  return {
    ...facts,
    home: {
      ...facts.home,
      record: null,
      standing: {
        place: 12,
        of: 15,
        group: "Western Conference",
        record: "7-18",
        points: null,
        season: "2026-27",
        updatedAt: Date.now() - 3_600_000,
      },
    },
    away: {
      ...facts.away,
      record: { wins: 14, losses: 9, draws: 0, since: "2026-10-22T23:30:00.000Z" },
      standing: {
        place: 2,
        of: 15,
        group: "Eastern Conference",
        record: "17-8",
        points: null,
        season: "2026-27",
        updatedAt: Date.now() - 3_600_000,
      },
    },
  };
}

/** `GET /api/sports/today`: three leagues' counts, one of them live. */
export function scheduleToday() {
  const at = (hoursFromNow: number) =>
    new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();
  const league = (
    leagueId: string,
    displayName: string,
    games: number,
    live: number,
    finals: number,
    next: string | null,
  ) => ({
    leagueId,
    displayName,
    sportId: "x",
    games,
    live,
    finals,
    firstStartsAt: at(-3),
    nextStartsAt: next,
  });
  return {
    from: at(-12),
    leagues: [
      league("nfl", "NFL", 2, 0, 0, at(4)),
      league("nba", "NBA", 6, 1, 2, at(2)),
      league("ncaam", "NCAA Men's Basketball", 36, 0, 0, at(1)),
      league("ncaaw", "NCAA Women's Basketball", 82, 0, 0, at(3)),
      league("epl", "Premier League", 5, 0, 5, null),
      league("laliga", "La Liga", 4, 0, 4, null),
      league("seriea", "Serie A", 3, 0, 3, null),
    ],
  };
}

/** `GET /api/sports/standings`: two conferences for most leagues, one table
 *  for soccer, many for college basketball, and none stored for the WNBA. */
export function scheduleStandings(leagueId: string | null) {
  const soccer = ["epl", "laliga", "bundesliga", "seriea", "ligue1", "ligamx", "ucl", "uel", "mls"];
  const isSoccer = soccer.includes(leagueId ?? "");
  const row = (rank: number, team: string, abbreviation: string, wins: number, losses: number) => ({
    rank,
    team,
    abbreviation,
    record: `${String(wins)}-${String(losses)}`,
    played: wins + losses + (isSoccer ? 4 : 0),
    wins,
    losses,
    ties: isSoccer ? 4 : null,
    otLosses: leagueId === "nhl" ? 3 : null,
    points: isSoccer ? wins * 3 + 4 : leagueId === "nhl" ? wins * 2 + 3 : null,
    pct:
      isSoccer || leagueId === "nhl"
        ? null
        : `.${String(Math.round((wins / (wins + losses)) * 1000))}`,
    gamesBehind: isSoccer ? null : rank === 1 ? "-" : String(rank - 1),
    diff: rank === 1 ? "+13" : "-4",
    streak: isSoccer ? null : rank === 1 ? "W5" : "L2",
  });
  // College conferences are longer, so the league has enough teams for the
  // standings search.
  const college = leagueId === "ncaam" || leagueId === "ncaaw";
  const table = (name: string, first: string) => ({
    name,
    rows: [
      row(1, first, first.slice(0, 3).toUpperCase(), 17, 8),
      row(2, "Second Place Club", "SPC", 12, 13),
      ...(college
        ? [3, 4, 5].map((rank) =>
            row(
              rank,
              `${name.replace(" Conference", "")} Team ${String(rank)}`,
              `T${String(rank)}`,
              9,
              14,
            ),
          )
        : []),
    ],
  });
  if (leagueId === "wnba") return { league: leagueId, standings: null };
  const groups = isSoccer
    ? [table("2026-27 Table", "Arsenal")]
    : leagueId === "ncaam" || leagueId === "ncaaw"
      ? [
          // The national poll comes first, then the conferences.
          {
            name: "AP Top 25 (Week 6)",
            kind: "ranking",
            rows: [
              {
                ...row(1, "Houston Cougars", "HOU", 10, 0),
                pct: null,
                gamesBehind: null,
                streak: null,
                previousRank: 3,
              },
              {
                ...row(2, "Purdue Boilermakers", "PUR", 9, 1),
                pct: null,
                gamesBehind: null,
                streak: null,
                previousRank: null,
              },
            ],
          },
          ...["America East", "Atlantic 10", "Big East", "Big Ten", "Big 12"].map((n) =>
            table(
              `${n} Conference`,
              // Three conferences have a team playing on the long day.
              n === "Big Ten"
                ? "Purdue Boilermakers"
                : n === "Big East"
                  ? "State College 4 Owls"
                  : n === "Big 12"
                    ? "Tech Institute 9 Bears"
                    : n === "Atlantic 10"
                      ? "State College 5 Owls"
                      : `${n} Leaders`,
            ),
          ),
        ]
      : [
          table("Eastern Conference", "Boston Celtics"),
          table("Western Conference", "Denver Nuggets"),
        ].map((group, g) =>
          // The NBA's stored tables carry each team's division.
          leagueId === "nba"
            ? {
                ...group,
                rows: [
                  ...group.rows,
                  row(
                    3,
                    g === 0 ? "New York Knicks" : "Utah Jazz",
                    g === 0 ? "NY" : "UTAH",
                    10,
                    15,
                  ),
                ].map((r, i) => ({
                  ...r,
                  division:
                    i === 1
                      ? g === 0
                        ? "Central"
                        : "Pacific"
                      : g === 0
                        ? "Atlantic"
                        : "Northwest",
                  divisionGamesBehind: i === 0 || i === 1 ? "-" : "7",
                })),
              }
            : group,
        );
  return {
    league: leagueId,
    standings: { season: "2026-27", updatedAt: new Date().toISOString(), groups },
  };
}

/** `GET /api/sports/team-games`: two results and two games to come, or
 *  nothing stored for the second-place club. */
export function scheduleTeamGames(leagueId: string | null, team: string | null) {
  const stored = team !== "Second Place Club";
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  return {
    league: leagueId,
    team,
    abbreviation: null,
    results: stored
      ? [
          {
            // Today's first game on the schedule fixture.
            providerEventId: `${leagueId ?? ""}-1`,
            date: new Date(days(Date.now()).today + 5 * HOUR).toISOString(),
            opponent: "NY",
            home: true,
            teamScore: 110,
            opponentScore: 99,
            outcome: "W",
          },
          {
            // A tie settled on penalties: still a draw, and it says who went
            // through.
            providerEventId: "pens-1",
            date: at(-2),
            opponent: "BHA",
            home: true,
            teamScore: 2,
            opponentScore: 2,
            outcome: "D",
            finalDetail: "FT-Pens",
            teamShootout: 4,
            opponentShootout: 3,
          },
          {
            // Before the stored dates: no step on the schedule covers it.
            providerEventId: "old-1",
            date: at(-4),
            opponent: "MIA",
            home: false,
            teamScore: 96,
            opponentScore: 101,
            outcome: "L",
            // The longest a result line gets: two overtimes at a neutral site.
            finalDetail: "Final/2OT",
            neutralSite: true,
            venue: "Mercedes-Benz Arena Berlin",
          },
        ]
      : [],
    upcoming: stored
      ? [
          {
            // The league's game tomorrow on the schedule fixture.
            providerEventId: `${leagueId ?? ""}-3`,
            date: new Date(days(Date.now()).tomorrow + 9 * HOUR).toISOString(),
            opponent: "Chicago Bulls",
            home: false,
            status: "scheduled",
            // The longest a coming game's line gets.
            opponentRank: 12,
            neutralSite: true,
            venue: "Mercedes-Benz Arena Berlin",
            shownOn: "ESPN, ABC, NBA TV",
          },
          {
            providerEventId: "t2",
            date: at(3),
            opponent: "Miami Heat",
            home: true,
            status: "postponed",
          },
        ]
      : [],
  };
}

/** `GET /api/sports/featured`: the NBA's second game today, on national TV
 *  in the evening. `league` swaps in another league's second game. */
export function scheduleFeatured(league = "nba") {
  const now = Date.now();
  const d = days(now);
  const t = TEAMS[league] ?? TEAMS["nba"];
  const side = (i: number, record: string) => ({
    name: t?.[i]?.[0] ?? "Team",
    abbreviation: t?.[i]?.[1] ?? null,
    logo: null,
    record,
  });
  return {
    from: new Date(d.today).toISOString(),
    featured: {
      league,
      displayName: league === "epl" ? "Premier League" : league.toUpperCase(),
      marketsEnabled: league === "nfl",
      providerEventId: `${league}-2`,
      startsAt: new Date(d.today + 9 * HOUR).toISOString(),
      status: "scheduled",
      home: side(2, "21-5"),
      away: side(3, "19-8"),
      broadcast: "ESPN",
      reasons: ["primetime", "top_of_table"],
    },
  };
}
