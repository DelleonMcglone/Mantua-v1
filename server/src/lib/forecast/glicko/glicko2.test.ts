import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyDay,
  DAY_SECONDS,
  expectedHome,
  forecastGlicko,
  GLICKO_SCALE,
  ratePeriod,
  splitProbabilities,
  START_VOLATILITY,
  teamAt,
  type GlickoParams,
  type GlickoTeam,
} from "./glicko2.ts";

const S = GLICKO_SCALE;
const mu = (r: number) => (r - 1500) / S;
const phi = (rd: number) => rd / S;

void test("reproduces Glickman's worked example (r 1464.06, RD 151.52, σ 0.05999)", () => {
  const out = ratePeriod(mu(1500), phi(200), 0.06, [
    { muJ: mu(1400), phiJ: phi(30), s: 1 },
    { muJ: mu(1550), phiJ: phi(100), s: 0 },
    { muJ: mu(1700), phiJ: phi(300), s: 0 },
  ]);
  assert.ok(Math.abs(out.mu * S + 1500 - 1464.06) < 0.01, String(out.mu * S + 1500));
  assert.ok(Math.abs(out.phi * S - 151.52) < 0.01, String(out.phi * S));
  assert.ok(Math.abs(out.sigma - 0.05999) < 0.00001, String(out.sigma));
});

void test("a period with no games only widens φ by σ", () => {
  const out = ratePeriod(0.5, 0.3, 0.06, []);
  assert.equal(out.mu, 0.5);
  assert.ok(Math.abs(out.phi - Math.sqrt(0.09 + 0.0036)) < 1e-12);
});

const P: GlickoParams = { home: 100, carry: 0.75, minGames: 1 };
const team = (over: Partial<GlickoTeam> = {}): GlickoTeam => ({
  mu: 0,
  phi: phi(100),
  sigma: START_VOLATILITY,
  games: 20,
  seasonGames: 20,
  lastDay: 100,
  lastAt: 100 * DAY_SECONDS,
  ...over,
});

void test("idle days add σ² each; a gap over 60 days applies the carry and resets the season count", () => {
  const t = team({ mu: 0.8 });
  const next = teamAt(t, 101, 101 * DAY_SECONDS, P);
  assert.equal(next.phi, t.phi); // the next day: no idle day
  const later = teamAt(t, 111, 111 * DAY_SECONDS, P); // 10 idle days
  assert.ok(Math.abs(later.phi ** 2 - (t.phi ** 2 + 10 * 0.06 ** 2)) < 1e-12);
  assert.equal(later.mu, 0.8);
  assert.equal(later.seasonGames, 20);
  const season = teamAt(t, 200, 200 * DAY_SECONDS, P);
  assert.ok(Math.abs(season.mu - 0.8 * 0.75) < 1e-12);
  assert.equal(season.seasonGames, 0);
  const fresh = teamAt(undefined, 5, 5 * DAY_SECONDS, P);
  assert.ok(Math.abs(fresh.phi * S - 350) < 1e-9);
});

void test("the forecast widens toward ½ when ratings are uncertain", () => {
  const strong = team({ mu: 1 });
  const weak = team({ mu: 0 });
  const sure = expectedHome(strong, weak, 0);
  const unsure = expectedHome({ ...strong, phi: phi(350) }, { ...weak, phi: phi(350) }, 0);
  assert.ok(sure > unsure && unsure > 0.5);
  // with no uncertainty it is the Elo curve on the same rating points (the paper
  // rounds 400/ln 10 to 173.7178, so the match is to about 1e-7)
  const elo = 1 / (1 + 10 ** (-(1 * S) / 400));
  assert.ok(Math.abs(expectedHome({ ...strong, phi: 0 }, { ...weak, phi: 0 }, 0) - elo) < 1e-6);
});

void test("soccer split matches the Elo model's draw rule and sums to one", () => {
  const s = splitProbabilities(0.6, 0.26);
  assert.ok(s.draw !== undefined);
  assert.ok(Math.abs(s.home + s.away + (s.draw ?? 0) - 1) < 1e-12);
  assert.ok(Math.abs((s.draw ?? 0) - 0.26 * 4 * 0.6 * 0.4) < 1e-12);
});

void test("applyDay: one period from pre-day states; home advantage folded consistently", () => {
  const teams = new Map<string, GlickoTeam>([
    ["A", team()],
    ["B", team()],
  ]);
  const day = 101;
  applyDay(
    teams,
    [
      {
        home: "A",
        away: "B",
        homeScore: 2,
        awayScore: 1,
        startsAt: day * DAY_SECONDS + 3600,
        neutral: false,
      },
    ],
    P,
  );
  const a = teams.get("A");
  const b = teams.get("B");
  assert.ok(a && b);
  // a home win was expected, so A gains less than B loses? symmetric φ: equal and opposite
  assert.ok(a.mu > 0 && b.mu < 0);
  assert.ok(Math.abs(a.mu + b.mu) < 1e-9);
  assert.equal(a.games, 21);
  assert.equal(a.lastDay, day);
  // the same win on a neutral ground moves ratings more (it was less expected)
  const n = new Map<string, GlickoTeam>([
    ["A", team()],
    ["B", team()],
  ]);
  applyDay(
    n,
    [
      {
        home: "A",
        away: "B",
        homeScore: 2,
        awayScore: 1,
        startsAt: day * DAY_SECONDS + 3600,
        neutral: true,
      },
    ],
    P,
  );
  assert.ok((n.get("A")?.mu ?? 0) > a.mu);
});

void test("a doubleheader (home then away the same day) is one period of two results", () => {
  const teams = new Map<string, GlickoTeam>([
    ["A", team()],
    ["B", team()],
  ]);
  const t0 = 101 * DAY_SECONDS;
  applyDay(
    teams,
    [
      { home: "A", away: "B", homeScore: 3, awayScore: 1, startsAt: t0 + 3600, neutral: false },
      { home: "B", away: "A", homeScore: 3, awayScore: 1, startsAt: t0 + 7200, neutral: false },
    ],
    P,
  );
  const a = teams.get("A");
  const b = teams.get("B");
  assert.ok(a && b);
  assert.equal(a.games, 22);
  // each won at home once: symmetric, ratings unchanged
  assert.ok(Math.abs(a.mu) < 1e-9 && Math.abs(b.mu) < 1e-9);
});

void test("forecastGlicko needs minGames for both sides", () => {
  const teams = new Map<string, GlickoTeam>([
    ["A", team({ games: 3 })],
    ["B", team()],
  ]);
  const game = {
    home: "A",
    away: "B",
    homeScore: 0,
    awayScore: 0,
    startsAt: 101 * DAY_SECONDS,
    neutral: false,
  };
  assert.equal(forecastGlicko(teams, game, { ...P, minGames: 5 }), null);
  const f = forecastGlicko(teams, game, P);
  assert.ok(f && f.homeBps > 5000 && f.homeBps + f.awayBps === 10_000);
});
