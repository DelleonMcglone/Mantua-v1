import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeSide, ESTIMATOR_WEIGHTS, type AnalysisFacts } from "./sports-intelligence.ts";

/** Task 084 — the quarterback weight belongs to the starter. */
function facts(injuries: AnalysisFacts["team"]["injuries"]): AnalysisFacts {
  return {
    league: "nfl",
    side: "home",
    team: {
      name: "Seattle Seahawks",
      record: { wins: 4, losses: 3, ties: 0 },
      recentForm: ["W", "L"],
      injuries,
    },
    opponent: {
      name: "Chicago Bears",
      record: { wins: 5, losses: 2, ties: 0 },
      recentForm: ["W", "W"],
      injuries: [],
    },
    headToHead: null,
    live: null,
    gameStatus: "scheduled",
    marketImpliedBps: null,
    marketAgeSeconds: null,
    liquidityUsdc: null,
    delayed: false,
  };
}
const base = analyzeSide(facts([])).probabilityBps;
const cost = (injuries: AnalysisFacts["team"]["injuries"]) =>
  base - analyzeSide(facts(injuries)).probabilityBps;
const rationale = (injuries: AnalysisFacts["team"]["injuries"]) =>
  analyzeSide(facts(injuries)).injuryContributions.team[0]?.rationale ?? "";

void describe("quarterback weight goes to the starter (Task 084)", () => {
  void it("a questionable backup costs the player weight and says so", () => {
    const lock = [
      { status: "questionable", player: "Drew Lock", position: "QB", isStarter: false },
    ];
    assert.equal(cost(lock), ESTIMATOR_WEIGHTS["playerQuestionableBps"]);
    assert.match(rationale(lock), /backup quarterback questionable/);
  });

  void it("a questionable starter costs the quarterback weight", () => {
    const starter = [
      { status: "questionable", player: "Sam Darnold", position: "QB", isStarter: true },
    ];
    assert.equal(cost(starter), ESTIMATOR_WEIGHTS["qbQuestionableBps"]);
    assert.match(rationale(starter), /starting quarterback questionable/);
  });

  void it("unknown starter: questionable counts as a player, out keeps the quarterback weight (D-124)", () => {
    const q = [{ status: "questionable", player: "Someone", position: "QB", isStarter: null }];
    assert.equal(cost(q), ESTIMATOR_WEIGHTS["playerQuestionableBps"]);
    assert.match(rationale(q), /starter status unknown/);
    const out = [{ status: "out", player: "Someone", position: "QB", isStarter: null }];
    assert.equal(cost(out), ESTIMATOR_WEIGHTS["qbOutBps"]);
    const ir = [{ status: "ir", player: "Someone", position: "QB" }];
    assert.equal(cost(ir), ESTIMATOR_WEIGHTS["qbOutBps"]);
  });

  void it("a known backup out costs the player weight, not the quarterback weight", () => {
    assert.equal(
      cost([{ status: "out", player: "Backup", position: "QB", isStarter: false }]),
      ESTIMATOR_WEIGHTS["playerOutBps"],
    );
  });
});
