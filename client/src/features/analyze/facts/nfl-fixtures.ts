/** Results of the shared NFL reads, in the server's shapes. Teams and figures are made up. */
const SOURCES = [
  "Data from nflverse (nflverse.com), licensed under CC BY 4.0.",
  "Sportsbook consensus from The Odds API, with the bookmaker margin removed.",
  "Prices from Polymarket.",
];
const LIMITS =
  "Regular season and playoffs only. No live scores, injuries, lineups or player statistics: those are in Mantua's other reads.";
const line = {
  winPercent: { "Harbor Gulls": "61.2%", "Mesa Foxes": "38.8%" },
  sportsbooks: 9,
  asOf: "Thursday, December 10, 2026 at 12:00 PM ET",
  firstRecorded: {
    asOf: "Monday, December 7, 2026 at 9:00 AM ET",
    winPercent: { "Harbor Gulls": "58%", "Mesa Foxes": "42%" },
  },
  movement: "moved 3.2 points toward the Harbor Gulls since it was first recorded",
};
const game = {
  week: 14,
  home: "Harbor Gulls",
  away: "Mesa Foxes",
  kickoff: "Thursday, December 10, 2026 at 8:15 PM ET",
  status: "not started",
  sportsbookConsensus: line,
  polymarket: {
    winPercent: { "Harbor Gulls": "63.5%", "Mesa Foxes": "36.5%" },
    liquidityUsd: 434000,
    volumeUsd: 1200500,
    updatedAt: "2026-12-10T17:00:00.000Z",
    url: "https://polymarket.com/event/x",
  },
};
const side = (team: string, record: string) => ({
  team,
  record,
  division: "AFC North",
  divisionRank: 1,
  conferenceRank: 3,
  pointDifferential: -12,
  lastGames: [
    { week: 13, date: "2026-12-06", opponent: "Stone Bears", at: "away", result: "won 24-17" },
  ],
  averages: {
    games: 12,
    offense: { "points a game": 24.1, "passing yards a game": 230.4 },
    allowed: { "points a game": 19.8 },
  },
});

export const NFL_FACTS = {
  nfl_research: {
    status: "ok",
    season: 2026,
    team: side("Harbor Gulls", "9-3"),
    opponent: side("Mesa Foxes", "6-5-1"),
    nextGame: game,
    laterGames: [
      {
        week: 15,
        home: "River Hawks",
        away: "Harbor Gulls",
        neutralSite: true,
        kickoff: "Sunday, December 20, 2026 at 1:00 PM ET",
        status: "not started",
        sportsbookConsensus: null,
      },
    ],
    headToHead: "The Harbor Gulls lead 12-9 since 1999",
    weather: { status: "forecast", text: "38°F with light wind at kickoff." },
    limits: LIMITS,
    sources: [...SOURCES, "Forecast from the US National Weather Service."],
  },
  nfl_week: {
    status: "ok",
    season: 2026,
    week: 14,
    games: [
      game,
      {
        week: 14,
        playoffs: true,
        home: "Stone Bears",
        away: "River Hawks",
        kickoff: "Sunday, December 6, 2026 at 1:00 PM ET",
        result: "Stone Bears 20, River Hawks 23",
        sportsbookConsensus: null,
      },
    ],
    limits: LIMITS,
    sources: SOURCES,
  },
  nfl_table: {
    status: "ok",
    season: 2026,
    teams: [
      {
        team: "Harbor Gulls",
        division: "AFC North",
        divisionRank: 1,
        conferenceRank: 3,
        record: "9-3",
        pointsFor: 289,
        pointsAgainst: 238,
        pointDifferential: 51,
      },
      {
        team: "Mesa Foxes",
        division: "NFC West",
        divisionRank: 2,
        conferenceRank: 7,
        record: "6-5-1",
        pointsFor: 240,
        pointsAgainst: 252,
        pointDifferential: -12,
      },
    ],
    note: "Regular season results as recorded. Mantua orders the table itself, so an official tiebreak may differ.",
    sources: SOURCES.slice(0, 1),
  },
} as const;
