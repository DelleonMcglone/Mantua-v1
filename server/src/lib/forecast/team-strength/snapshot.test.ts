import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { TeamGameLine } from "./pbp.ts";
import { adjustedEfficiency, buildSnapshot, FEATURE_VERSION } from "./snapshot.ts";

function line(over: Partial<TeamGameLine>): TeamGameLine {
  return {
    gameId: "g",
    season: 2026,
    week: 1,
    gameDate: "2026-09-13",
    seasonType: "REG",
    team: "A",
    opponent: "B",
    isHome: true,
    plays: 60,
    epaSum: 6,
    successSum: 30,
    passPlays: 35,
    passEpaSum: 5,
    rushPlays: 25,
    rushEpaSum: 1,
    ...over,
  };
}

// Week 1: A beat B on EPA (+0.10/play vs −0.05). Week 2: A at C, B at D.
const LINES: TeamGameLine[] = [
  line({ gameId: "w1", team: "A", opponent: "B", epaSum: 6 }),
  line({ gameId: "w1", team: "B", opponent: "A", isHome: false, epaSum: -3 }),
  line({ gameId: "w2a", week: 2, gameDate: "2026-09-20", team: "A", opponent: "C", epaSum: 3 }),
  line({
    gameId: "w2a",
    week: 2,
    gameDate: "2026-09-20",
    team: "C",
    opponent: "A",
    isHome: false,
    epaSum: 0,
  }),
  line({ gameId: "w2b", week: 2, gameDate: "2026-09-20", team: "B", opponent: "D", epaSum: 0 }),
  line({
    gameId: "w2b",
    week: 2,
    gameDate: "2026-09-20",
    team: "D",
    opponent: "B",
    isHome: false,
    epaSum: 3,
  }),
  // A preseason line that must never count.
  line({
    gameId: "pre",
    week: 1,
    gameDate: "2026-08-20",
    seasonType: "PRE",
    team: "A",
    opponent: "B",
    epaSum: 60,
  }),
];
const PRIORS = new Map([
  ["A", 1550],
  ["B", 1450],
  ["C", 1500],
]);

const snap = (team: string, opp: string, asOfDate: string, week: number) =>
  buildSnapshot({
    team,
    opponent: opp,
    season: 2026,
    week,
    seasonType: "REG",
    asOfDate,
    lines: LINES,
    priorRatings: PRIORS,
    ingestedAt: "2026-11-03T00:00:00Z",
  });

void describe("TeamStrengthSnapshot (Task 085) — point-in-time integrity", () => {
  void it("a game cannot affect its own snapshot: the week-1 cutoff sees no games", () => {
    const s = snap("A", "B", "2026-09-13", 1);
    assert.equal(s.games, 0);
    assert.equal(s.adjOffEpa, null);
    assert.equal(s.rawOffEpa, null);
    assert.deepEqual(s.missingness, ["no_games_before_cutoff"]);
    assert.equal(s.priorRating, 1550);
  });

  void it("a later week's results never reach an earlier forecast", () => {
    const wk2 = snap("A", "C", "2026-09-20", 2);
    assert.equal(wk2.games, 1); // only week 1
    assert.ok(Math.abs((wk2.rawOffEpa ?? 0) - 0.1) < 1e-9);
    const later = buildSnapshot({
      team: "A",
      opponent: "C",
      season: 2026,
      week: 2,
      seasonType: "REG",
      asOfDate: "2026-09-20",
      lines: LINES.concat([
        line({
          gameId: "w9",
          week: 9,
          gameDate: "2026-11-01",
          team: "A",
          opponent: "D",
          epaSum: 90,
        }),
      ]),
      priorRatings: PRIORS,
      ingestedAt: "x",
    });
    assert.deepEqual(
      { g: later.games, raw: later.rawOffEpa, adj: later.adjOffEpa },
      { g: wk2.games, raw: wk2.rawOffEpa, adj: wk2.adjOffEpa },
    );
  });

  void it("preseason lines are excluded from every feature", () => {
    const s = snap("A", "C", "2026-09-20", 2);
    assert.equal(s.games, 1);
    assert.ok((s.rawOffEpa ?? 99) < 1); // the +60 preseason line is absent
  });

  void it("strength of schedule uses opponents' PRIOR ratings, and flags a missing one", () => {
    const s = snap("B", "D", "2026-09-20", 2);
    assert.equal(s.strengthOfSchedule, 1550);
    const d = snap("D", "B", "2026-09-27", 3); // D played B (1450) only
    assert.equal(d.strengthOfSchedule, 1450);
    assert.ok(d.missingness.includes("no_prior_rating")); // D has no prior
    const a = snap("A", "D", "2026-09-27", 3); // A played B (1450) and C (1500)
    assert.equal(a.strengthOfSchedule, 1475);
  });

  void it("is deterministic and versioned", () => {
    const x = snap("A", "D", "2026-09-27", 3);
    const y = snap("A", "D", "2026-09-27", 3);
    assert.deepEqual(x, y);
    assert.equal(x.featureVersion, FEATURE_VERSION);
    assert.equal(x.sourcePublishedAt, null);
  });
});

void describe("adjustedEfficiency", () => {
  void it("credits an offence more for EPA scored against a stronger defence, and converges", () => {
    const adj = adjustedEfficiency(
      LINES.filter((l) => l.seasonType === "REG" && l.gameDate < "2026-09-27"),
      { priorPlays: 0, iterations: 20 },
    );
    const a = adj.get("A");
    const b = adj.get("B");
    assert.ok(a && b);
    assert.ok(a.off > b.off);
    // A's defence allowed −0.05 to B and 0 to C → better (more negative) than D's which allowed 0.
    assert.ok(a.def < (adj.get("D")?.def ?? 0));
    assert.equal(a.games, 2);
  });

  void it("with a heavy prior, one game barely moves a team off zero", () => {
    const adj = adjustedEfficiency(LINES.slice(0, 2), { priorPlays: 10_000, iterations: 5 });
    assert.ok(Math.abs(adj.get("A")?.off ?? 1) < 0.001);
  });
});
