import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  beforeKickoff,
  dueDecisions,
  joinLive,
  type LiveForecastRow,
  type StoredForecast,
} from "./live.ts";

const H = 3_600_000;
const k = 100 * H; // kickoff

void describe("live forecasts (Task 006)", () => {
  void it("due: report from kickoff − 24 h, inactives from kickoff − 1 h, nothing at or after kickoff", () => {
    const g = [{ gameId: "g", season: 2026, kickoffMs: k }];
    assert.deepEqual(dueDecisions(g, k - 25 * H), []);
    assert.deepEqual(
      dueDecisions(g, k - 24 * H).map((d) => d.decision),
      ["report"],
    );
    assert.deepEqual(
      dueDecisions(g, k - 0.5 * H).map((d) => d.decision),
      ["report", "inactives"],
    );
    assert.deepEqual(dueDecisions(g, k), []);
  });
  void it("rows at or after kickoff, or not a probability, are refused and counted; exactly 0 or 1 is kept", () => {
    const row = (kickoffMs: number, pHomeWin = 0.6): LiveForecastRow => ({
      model: "elo",
      modelVersion: "1",
      gameId: "g",
      season: 2026,
      decision: "report",
      pHomeWin,
      kickoffMs,
      inputs: {},
    });
    const r = beforeKickoff(
      [row(k), row(k - 1), row(k + H), row(k + H, 1), row(k + H, 1.2), row(k + H, Number.NaN)],
      k,
    );
    assert.equal(r.keep.length, 2); // a forecast of exactly 1 is kept; scoring clips and counts it
    assert.equal(r.refused, 4);
  });
  const f = (
    gameId: string,
    recordedMs = k - 2 * H,
    kickoffMs = k,
    decision: "report" | "inactives" = "report",
  ): StoredForecast => ({
    model: "elo",
    modelVersion: "1",
    gameId,
    season: 2026,
    decision,
    pHomeWin: 0.65,
    kickoffMs,
    recordedMs,
  });
  void it("scoring joins at read time; pending, ties, moved games and late rows are excluded and counted", () => {
    const groups = joinLive(
      [
        f("won"),
        f("tie"),
        f("moved"),
        f("late", k + 1),
        f("open"),
        f("won", k - 0.5 * H, k, "inactives"),
      ],
      [
        { gameId: "won", kickoffMs: k, homeWon: 1, closingHomeProb: 0.7 },
        { gameId: "tie", kickoffMs: k, homeWon: null, closingHomeProb: 0.5 },
        { gameId: "moved", kickoffMs: k + 3 * H, homeWon: 0, closingHomeProb: 0.5 },
        { gameId: "late", kickoffMs: k, homeWon: 0, closingHomeProb: 0.5 },
      ],
      new Map([[2026, 0.56]]),
    );
    assert.equal(groups.length, 2);
    const report = groups.find((g) => g.decision === "report");
    assert.ok(report);
    assert.equal(report.rows.length, 1);
    assert.deepEqual(report.excluded, { pending: 1, tie: 1, rescheduled: 1, afterKickoff: 1 });
    assert.equal(report.rows[0].pMarket, 0.7);
    assert.equal(report.rows[0].pBase, 0.56);
    assert.equal(report.rows[0].segments["favourite band (forecast)"], "60–70");
  });
});
