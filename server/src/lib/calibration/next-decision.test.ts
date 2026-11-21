import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextDecisionTime } from "./next-decision.ts";

const H = 3_600_000;
const M = 60_000;
const k = 100 * H; // kickoff

void describe("next decision time (live recorder cadence)", () => {
  const g = (kickoffMs: number, gameId = "g") => ({ gameId, season: 2026, kickoffMs });

  void it("finds kickoff − 1 h when it falls after `after` and at or before `until`", () => {
    assert.equal(nextDecisionTime([g(k)], k - H - 5 * M, k - H + 35 * M), k - H);
    assert.equal(nextDecisionTime([g(k)], k - H - 5 * M, k - H), k - H, "until is inclusive");
  });

  void it("finds kickoff − 24 h the same way", () => {
    assert.equal(nextDecisionTime([g(k)], k - 24 * H - M, k - 24 * H + M), k - 24 * H);
  });

  void it("a decision time at or before `after` has been handled and is not returned", () => {
    assert.equal(nextDecisionTime([g(k)], k - H, k - H + 40 * M), null);
    assert.equal(nextDecisionTime([g(k)], k - H + M, k - 10 * M), null);
  });

  void it("returns null when the next decision time is past `until`", () => {
    assert.equal(nextDecisionTime([g(k)], k - 3 * H, k - 2 * H), null);
  });

  void it("returns the earliest of several games and decisions, and repeats for the next one", () => {
    const games = [g(k + 25 * M, "late"), g(k + 5 * M, "early"), g(k + 24 * H, "tomorrow")];
    const from = k - H - 5 * M;
    const first = nextDecisionTime(games, from, from + 40 * M);
    assert.equal(first, k - H + 5 * M);
    assert.equal(nextDecisionTime(games, first, from + 40 * M), k - H + 25 * M);
    assert.equal(nextDecisionTime(games, k - H + 25 * M, from + 40 * M), null);
    assert.equal(nextDecisionTime(games, k - H + 25 * M, k + M), k, "the −24 h of tomorrow's game");
  });

  void it("two games sharing a kickoff give one decision time", () => {
    const games = [g(k, "a"), g(k, "b")];
    assert.equal(nextDecisionTime(games, k - H - M, k - H + M), k - H);
    assert.equal(nextDecisionTime(games, k - H, k - H + M), null);
  });

  void it("an empty schedule has no decision time", () => {
    assert.equal(nextDecisionTime([], 0, k), null);
  });
});
