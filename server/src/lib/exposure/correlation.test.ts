import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { cholesky, inverseNormal, normalFrom } from "../scenarios/gaussian.ts";
import { HOME } from "../scenarios/payout-rule-fake.ts";
import { slatePnl } from "../scenarios/slate-pnl.ts";
import { slateRisk } from "../scenarios/slate-risk.ts";
import {
  exposureRho,
  homeRho,
  leagueHomeRho,
  modelAt,
  readModels,
  signFlips,
  type CorrelationModel,
} from "./correlation-model.ts";
import { chooseShrink, fitCorrelation } from "./correlation.ts";
import { errorFor, pairsOf, type GameError } from "./pairs.ts";

const GRID = [0, 0.25, 0.5, 0.75, 1];
const TEAMS = Array.from({ length: 32 }, (_, k) => `T${String(k)}`);

/** Seasons of 17 weeks × 16 games at p = 0.5. Each team-season has a hidden strength the model does not know; `c2` is the share of a game's hidden variable it explains. */
function synthetic(seasons: number, c2: number, seed: number): GameError[] {
  const rand = seededRandom(seed);
  const normal = normalFrom(rand);
  const c = Math.sqrt(c2);
  const out: GameError[] = [];
  for (let s = 0; s < seasons; s += 1) {
    const strength = new Map(TEAMS.map((t) => [t, normal()]));
    for (let w = 1; w <= 17; w += 1) {
      const order = [...TEAMS].sort(() => rand() - 0.5);
      for (let k = 0; k < 16; k += 1) {
        const [home, away] = [order[2 * k] ?? "", order[2 * k + 1] ?? ""];
        const z =
          c * (strength.get(home) ?? 0) -
          c * (strength.get(away) ?? 0) +
          Math.sqrt(1 - 2 * c2) * normal();
        out.push({
          season: 2010 + s,
          week: w,
          gameId: `${String(s)}-${String(w)}-${String(k)}`,
          home,
          away,
          pHome: 0.5,
          homeWon: z > 0,
        });
      }
    }
  }
  return out;
}

void describe("the correlation estimate (Task 024)", () => {
  void it("a standardized error, and each pair's kind, by hand", () => {
    const g: GameError = {
      season: 2025,
      week: 3,
      gameId: "a",
      home: "BUF",
      away: "MIA",
      pHome: 0.8,
      homeWon: true,
    };
    // (1 − 0.8) ÷ √(0.8 × 0.2) = 0.5 for the home team; the away team's error is its mirror
    assert.deepEqual(
      [errorFor(g, "BUF"), errorFor(g, "MIA")].map((x) => Math.round(x * 1e6) / 1e6),
      [0.5, -0.5],
    );
    const games = [
      g,
      { ...g, gameId: "b", week: 4, home: "NYJ", away: "BUF", pHome: 0.5, homeWon: true },
      { ...g, gameId: "c", week: 3, home: "PHI", away: "DAL", pHome: 0.5, homeWon: true },
      { ...g, gameId: "d", week: 9, home: "SF", away: "LAR", pHome: 0.5, homeWon: false },
    ];
    const kinds = pairsOf(games).map((p) => [p.kind, Math.round(p.product * 100) / 100]);
    // BUF won at home (+0.5) and lost away (−1): −0.5. The week-3 pair: 0.5 × 1. The rest are other weeks
    assert.deepEqual(kinds, [
      ["same_team", -0.5],
      ["same_week", 0.5],
      ["other", -0.5],
      ["other", 1],
      ["other", -1],
      ["other", -1],
    ]);
  });
  void it("synthetic data with a known correlation: the same-team estimate recovers it and the rest stay at zero", () => {
    // hidden correlation 0.4 between two games of one team gives an error correlation of (2 ÷ π) asin(0.4) = 0.262
    const known = (2 / Math.PI) * Math.asin(0.4);
    const fit = fitCorrelation(synthetic(24, 0.4, 7), { shrinkGrid: GRID, minPairs: 200 });
    const t = fit.same_team;
    assert.ok(
      t.raw !== null && Math.abs(t.raw - known) < 0.03,
      `raw ${String(t.raw)} against ${String(known)}`,
    );
    assert.ok(
      t.ci !== null && t.ci.lo > 0.15 && t.ci.hi < 0.37 && t.ci.lo < t.raw && t.raw < t.ci.hi,
    );
    assert.ok(t.lambda >= 0.75 && Math.abs(t.rho - t.lambda * t.raw) < 1e-4 && !t.small);
    for (const k of ["same_week", "other"] as const) assert.ok(Math.abs(fit[k].raw ?? 1) < 0.02, k);
  });
  void it("with no true correlation the estimates are shrunk to nearly nothing, and never past the raw value", () => {
    const fit = fitCorrelation(synthetic(3, 0, 11), { shrinkGrid: GRID, minPairs: 200 });
    for (const k of ["same_team", "same_week", "other"] as const) {
      assert.ok(Math.abs(fit[k].rho) <= Math.abs(fit[k].raw ?? 0) + 1e-9, k);
      assert.ok(Math.abs(fit[k].rho) < 0.03, `${k} ${String(fit[k].rho)}`);
      assert.ok(fit[k].ci !== null && fit[k].ci.lo <= 0.02 && fit[k].ci.hi >= -0.02, k);
    }
  });
  void it("shrinkage is chosen walk-forward: noise is shrunk to zero, a steady signal is kept; small samples are flagged; the vault is refused", () => {
    const steady = Array.from({ length: 40 }, (_, k) => ({
      kind: "same_team" as const,
      block: 202501 + (k % 10),
      product: 0.3,
    }));
    const noise = Array.from({ length: 40 }, (_, k) => ({
      kind: "same_team" as const,
      block: 202501 + (k % 10),
      product: k % 2 === 0 ? 1 : -1,
    })).map((p, k) => ({ ...p, product: p.product * (Math.floor(k / 10) % 2 === 0 ? 1 : -1) }));
    assert.equal(chooseShrink(steady, GRID), 1);
    assert.equal(chooseShrink(noise, GRID), 0);
    const few = fitCorrelation(synthetic(1, 0, 3).slice(0, 40), {
      shrinkGrid: GRID,
      minPairs: 200,
    });
    assert.equal(few.same_team.small, true);
    assert.throws(
      () =>
        fitCorrelation([{ ...synthetic(1, 0, 3)[0], season: 2008 }], {
          shrinkGrid: GRID,
          minPairs: 1,
        }),
      /never estimated on vault data \(season 2008\)/,
    );
  });
});

void describe("the correlation model applied (Task 024)", () => {
  const est = (rho: number) => ({
    pairs: 5000,
    raw: rho,
    lambda: 1,
    rho,
    ci: { lo: rho - 0.02, hi: rho + 0.02 },
    small: false,
  });
  const model = (version: number, team: number, at: string): CorrelationModel => ({
    version,
    fittedAt: Date.parse(at),
    data: { source: "test", seasons: [2025], games: 272, from: "2025-09-04", to: "2026-01-04" },
    estimates: { same_team: est(team), same_week: est(0.05), other: est(0) },
  });
  const m = model(1, 0.2, "2026-11-01T00:00:00Z");
  const game = (gameId: string, home: string, away: string, week = "w12") => ({
    gameId,
    home,
    away,
    week,
  });
  void it("by league (Track C5): no estimate crosses leagues or reaches a league without one", () => {
    const models = new Map([["nfl", m]]);
    const nba = (id: string, home: string, away: string) => ({
      ...game(id, home, away),
      league: "nba",
    });
    // an unlabelled game is the NFL, as before
    assert.equal(leagueHomeRho(models, game("a", "PHI", "DAL"), game("c", "BUF", "MIA")), 0.05);
    assert.equal(
      leagueHomeRho(models, { ...game("a", "PHI", "DAL"), league: "nfl" }, game("c", "BUF", "MIA")),
      0.05,
    );
    assert.equal(leagueHomeRho(models, game("a", "PHI", "DAL"), nba("x", "PHI", "BOS")), 0);
    assert.equal(leagueHomeRho(models, nba("x", "PHI", "BOS"), nba("y", "PHI", "NYK")), 0);
    assert.equal(leagueHomeRho(models, nba("x", "PHI", "BOS"), nba("x", "PHI", "BOS")), 1);
  });
  void it("between two games: a shared team (with its sign), the same week, or neither", () => {
    assert.equal(homeRho(m, game("a", "PHI", "DAL"), game("b", "PHI", "NYG", "w13")), 0.2);
    // PHI at home in one and away in the other: when PHI is strong, one home team wins and the other loses
    assert.equal(homeRho(m, game("a", "PHI", "DAL"), game("b", "NYG", "PHI", "w13")), -0.2);
    assert.equal(homeRho(m, game("a", "PHI", "DAL"), game("c", "BUF", "MIA")), 0.05);
    assert.equal(homeRho(m, game("a", "PHI", "DAL"), game("d", "SF", "LAR", "w13")), 0);
    assert.deepEqual(
      [
        homeRho(null, game("a", "PHI", "DAL"), game("b", "PHI", "NYG")),
        homeRho(m, game("a", "PHI", "DAL"), game("a", "PHI", "DAL")),
      ],
      [0, 1],
    );
    // a portfolio long PHI at home (g2) and long PHI away (g3) is exposed the same way in both: +0.2
    const games = new Map([
      ["g2", game("g2", "PHI", "DAL")],
      ["g3", game("g3", "NYG", "PHI", "w13")],
    ]);
    assert.equal(
      exposureRho(
        m,
        games,
        new Map([
          ["g2", 1],
          ["g3", -1],
        ]),
      )("g2", "g3"),
      0.2,
    );
  });
  void it("versions: the one in force at a time, and a sign flip between refits is flagged", () => {
    const versions = [m, model(2, -0.1, "2026-11-10T00:00:00Z")];
    assert.deepEqual(
      [
        modelAt(versions, Date.parse("2026-11-05T00:00:00Z"))?.version,
        modelAt(versions, Date.parse("2026-11-12T00:00:00Z"))?.version,
        modelAt(versions, 0),
      ],
      [1, 2, null],
    );
    assert.deepEqual([signFlips(versions, 2), signFlips(versions, 1)], [["same_team"], []]);
    const stored = readModels();
    assert.ok(
      stored.length >= 1 && stored.every((v) => v.data.seasons.every((s) => s < 2006 || s > 2009)),
    );
  });
});

void describe("the correlated simulation (Task 024)", () => {
  const two = [
    { gameId: "a", pHome: 0.5 },
    { gameId: "b", pHome: 0.5 },
  ];
  const long = (gameId: string) => ({
    gameId,
    paysOnHome: true,
    contracts: 100,
    price: 0.5,
    notRefunded: 0,
    rule: HOME,
  });
  void it("the numerical pieces: the inverse normal, seeded normals, and a Cholesky factor", () => {
    assert.deepEqual(
      [
        inverseNormal(0.5),
        Math.round(inverseNormal(0.975) * 1e4) / 1e4,
        Math.round(inverseNormal(0.01) * 1e4) / 1e4,
      ],
      [0, 1.96, -2.3263],
    );
    const draw = normalFrom(seededRandom(5));
    const xs = Array.from({ length: 20_000 }, () => draw());
    const mean = xs.reduce((a, x) => a + x, 0) / xs.length;
    assert.ok(
      Math.abs(mean) < 0.03 && Math.abs(xs.reduce((a, x) => a + x * x, 0) / xs.length - 1) < 0.03,
    );
    assert.deepEqual(
      cholesky([
        [1, 0.6],
        [0.6, 1],
      ]),
      {
        l: [
          [1, 0],
          [0.6, 0.8],
        ],
        scaled: 1,
      },
    );
    // an impossible matrix is pulled toward independence until it is usable, and says so
    assert.ok(
      cholesky([
        [1, 0.9, -0.9],
        [0.9, 1, 0.9],
        [-0.9, 0.9, 1],
      ]).scaled < 1,
    );
  });
  void it("each game keeps its probability, and correlated games lose together: matching the known result", () => {
    const independent = slateRisk([long("a"), long("b")], two, () => 0, { simulations: 40_000 });
    const tied = slateRisk([long("a"), long("b")], two, () => 0.6, { simulations: 40_000 });
    // both lose with probability ¼ when independent; with hidden correlation 0.6 it is ¼ + asin(0.6) ÷ 2π = 0.3524
    const known = 0.25 + Math.asin(0.6) / (2 * Math.PI);
    assert.ok(
      Math.abs(independent.probabilityOfLoss - 0.25) < 0.01,
      String(independent.probabilityOfLoss),
    );
    assert.ok(Math.abs(tied.probabilityOfLoss - known) < 0.01, String(tied.probabilityOfLoss));
    // the expected P&L does not move (each game still wins half the time), the bad week is the same −100, the shortfall the same
    assert.ok(Math.abs(independent.expectedPnl) < 1.5 && Math.abs(tied.expectedPnl) < 1.5);
    assert.deepEqual(
      [tied.badWeek, tied.worstCase, tied.expectedShortfall, tied.correlationScaled],
      [-100, -100, -100, 1],
    );
    assert.deepEqual(tied.contributions, [
      { gameId: "a", inBadWeeks: -50 },
      { gameId: "b", inBadWeeks: -50 },
    ]);
  });
  void it("seeded: the same inputs give the same figures; slatePnl carries both versions when a model is given", () => {
    assert.deepEqual(
      slateRisk([long("a"), long("b")], two, () => 0.3),
      slateRisk([long("a"), long("b")], two, () => 0.3),
    );
    const plain = slatePnl([long("a"), long("b")], two);
    assert.equal(plain.correlated, null);
    assert.match(
      plain.flags.at(0) ?? "",
      /^Games are treated as independent: this is the comparison version\./,
    );
    const both = slatePnl([long("a"), long("b")], two, false, { version: 3, rho: () => 0.6 });
    // the independent figures stay as they were, and the correlated ones sit beside them;
    // each game is lost at 0.5(1−t) and tied (paying half, P&L 0) at t = 8/2383: P(loss) = (0.5(1−t))² + 2 × 0.5(1−t) × t
    assert.deepEqual(
      [both.probabilityOfLoss, both.expectedPnl, both.correlated?.modelVersion],
      [0.2517, 0, 3],
    );
    assert.ok((both.correlated?.probabilityOfLoss ?? 0) > 0.33);
    assert.match(both.flags.at(0) ?? "", /^Games are drawn with correlation model version 3/);
  });
});
