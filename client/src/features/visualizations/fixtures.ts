/**
 * Task 116 — deterministic tool results for the adapter and registry
 * tests, shaped like the server's. Illustrative values only (the
 * specification's Eagles–Cowboys example); nothing here ships in the app.
 */

/** A pregame `mantua_analyze_market` result for the home side. */
export function analysisResult(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: "ok",
    side: "home",
    team: "Philadelphia Eagles",
    opponent: "Dallas Cowboys",
    game: { providerEventId: "401", homeTeam: "Philadelphia Eagles", awayTeam: "Dallas Cowboys" },
    production: { source: "model", model: "v_adjustments", version: "1" },
    probabilities: { marketHomeBps: 6400 },
    market: { marketId: "0xabc", impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 30 },
    analysis: { probabilityBps: 6800 },
    brief: { status: "pregame" },
    snapshot: {
      asOf: "2026-12-10T02:00:00.000Z",
      home: {
        name: "Philadelphia Eagles",
        record: { wins: 10, losses: 3, ties: 0, season: 2026, asOf: "2026-12-09T12:00:00.000Z" },
        differential: { pointsFor: 356, pointsAgainst: 250 },
      },
      away: {
        name: "Dallas Cowboys",
        record: { wins: 6, losses: 6, ties: 1, season: 2026, asOf: "2026-12-09T12:00:00.000Z" },
        differential: { pointsFor: 287, pointsAgainst: 320 },
      },
      line: {
        observations: 5,
        firstAt: "2026-12-07T15:00:00.000Z",
        latestAt: "2026-12-10T01:00:00.000Z",
        sportsbook: "DraftKings",
        firstHomeBps: 6100,
        latestHomeBps: 6400,
      },
    },
    ...over,
  };
}

/** A `get_team_stats` result from the official standings. */
export function teamStats(name: string, record: Record<string, unknown>): Record<string, unknown> {
  return {
    status: "ok",
    team: { name, key: `nfl:${name.slice(0, 3).toUpperCase()}`, league: "nfl" },
    record: { season: "2026", seasonType: "regular", ties: 0, ...record },
    recordSource: "official standings feed (team_records)",
  };
}

/** One band of a `mantua_forecast_calibration` result. */
export const calibrationBand = (fromBps: number, games: number, observedBps: number) => ({
  fromBps,
  toBps: fromBps + 1000,
  games,
  meanPredictedBps: fromBps + 500,
  observedBps,
  thin: games < 10,
});

/** A `mantua_forecast_calibration` result: 60 settled games in three bands. */
export function calibrationResult(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: "ok",
    generatedAt: "2026-12-10T05:00:00.000Z",
    scope: { league: "nfl" },
    period: { from: "2026-09-10T00:20:00.000Z", to: "2026-12-08T01:15:00.000Z" },
    games: 60,
    leftOut: { noReference: 4, pending: 16 },
    versions: [
      { version: "a1b2c3", games: 44 },
      { version: "d4e5f6", games: 16 },
    ],
    sufficient: true,
    minimumGames: 30,
    minimumGamesPerBand: 10,
    bins: [
      calibrationBand(4000, 6, 3333),
      calibrationBand(5000, 24, 5417),
      calibrationBand(6000, 30, 7000),
    ],
    calibrationErrorBps: 420,
    brier: {
      games: 60,
      model: 0.2312,
      baseline: 0.2268,
      difference: { value: 0.0044, lo: -0.0031, hi: 0.012 },
      label: "within the noise",
    },
    ...over,
  };
}
