import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bandErrors,
  favouriteSource,
  impliedFromAmerican,
  logLoss,
  parseSourceGames,
  pastLineForecasts,
  resultsForecasts,
  stretch,
  type Scored,
  type SourceGame,
} from "./favourite-source.ts";

const game = (over: Partial<SourceGame>): SourceGame => ({
  season: 2020,
  day: "2020-09-13",
  home: "KC",
  away: "LV",
  homeScore: 27,
  awayScore: 20,
  neutral: false,
  marketHome: 0.85,
  spread: 7,
  ...over,
});

test("parse: vig removed, relocated codes folded, unplayed and later seasons dropped", () => {
  const rows = [
    {
      season: "2019",
      gameday: "2019-09-15",
      home_team: "OAK",
      away_team: "KC",
      home_score: "10",
      away_score: "28",
      home_moneyline: "250",
      away_moneyline: "-300",
      spread_line: "-7",
      location: "Home",
    },
    {
      season: "2019",
      gameday: "2019-09-08",
      home_team: "KC",
      away_team: "SD",
      home_score: "",
      away_score: "",
      home_moneyline: "NA",
      away_moneyline: "NA",
      spread_line: "NA",
      location: "Home",
    },
    {
      season: "2030",
      gameday: "2030-09-08",
      home_team: "KC",
      away_team: "LV",
      home_score: "1",
      away_score: "0",
      home_moneyline: "-110",
      away_moneyline: "-110",
      spread_line: "0",
      location: "Neutral",
    },
  ];
  const games = parseSourceGames(rows, 2025);
  assert.equal(games.length, 1);
  assert.equal(games[0]?.home, "LV");
  assert.equal(games[0]?.spread, -7);
  const ph = impliedFromAmerican(250);
  const pa = impliedFromAmerican(-300);
  assert.ok(Math.abs((games[0]?.marketHome ?? 0) - ph / (ph + pa)) < 1e-12);
});

test("forecasts are formed before the game: the first meeting knows nothing but home field", () => {
  const games = [game({}), game({ day: "2020-09-20", home: "LV", away: "KC", spread: -6 })];
  const results = resultsForecasts(games);
  assert.ok(Math.abs((results[0] ?? 0) - 1 / (1 + 10 ** (-48 / 400))) < 1e-12);
  assert.ok((results[1] ?? 1) < 0.5 + 0.07, "the Chiefs' win lowers the Raiders at home");
  const past = pastLineForecasts(games);
  assert.ok(
    (past[0] ?? 0) > 0.5 && (past[0] ?? 1) < 0.6,
    "only the home points, not this game's spread",
  );
  assert.ok((past[1] ?? 1) < 0.5, "the first game's spread now rates the Chiefs higher");
});

test("stretch pushes away from 50% and keeps 50% in place", () => {
  assert.equal(stretch(0.5, 1.4), 0.5);
  assert.ok(stretch(0.7, 1.4) > 0.7);
  assert.ok(stretch(0.3, 1.4) < 0.3);
  assert.ok(Math.abs(stretch(0.7, 1) - 0.7) < 1e-12);
});

test("the band is chosen by the selector, for either side, and ties are left out", () => {
  const rows: Scored[] = [
    { game: game({ marketHome: 0.85 }), forecast: 0.7 },
    { game: game({ marketHome: 0.15, homeScore: 10, awayScore: 30 }), forecast: 0.4 },
    { game: game({ marketHome: 0.6 }), forecast: 0.9 },
    { game: game({ marketHome: 0.9, homeScore: 20, awayScore: 20 }), forecast: 0.9 },
  ];
  const market = bandErrors(rows, (r) => r.game.marketHome);
  assert.equal(market.length, 2);
  assert.ok(Math.abs((market[0] ?? 0) + 0.3) < 1e-12);
  assert.ok(Math.abs((market[1] ?? 0) + 0.4) < 1e-12, "the away favourite: 0.6 forecast, won");
  assert.deepEqual(
    bandErrors(rows, (r) => r.forecast).map((x) => Math.round(x * 100) / 100),
    [-0.1],
  );
  assert.ok((logLoss(rows) ?? 0) > 0);
});

test("the report scores the sportsbook identically in both bands", () => {
  const games = Array.from({ length: 40 }, (_, i) =>
    game({
      day: `2020-10-${String(1 + (i % 28)).padStart(2, "0")}`,
      home: i % 2 ? "KC" : "LV",
      away: i % 2 ? "LV" : "KC",
      homeScore: i % 5 ? 27 : 13,
      awayScore: 20,
      marketHome: i % 2 ? 0.85 : 0.4,
    }),
  );
  const r = favouriteSource(games, 2020, { seed: 1, resamples: 200 });
  assert.equal(r.games, 40);
  assert.equal(r.rows.length, 5);
  assert.deepEqual(r.rows[0]?.marketBand, r.rows[0]?.ownBand);
});
