import assert from "node:assert/strict";
import test from "node:test";

import { decideScheduleSettlement, type SettleGame } from "./market-settle.ts";

const game = (over: Partial<SettleGame> = {}): SettleGame => ({
  providerEventId: "401800001",
  status: "final",
  homeScore: 110,
  awayScore: 102,
  finalDetail: null,
  ...over,
});
const resolve = (winningOutcomeIndex: number) => ({
  kind: "resolve" as const,
  providerEventId: "401800001",
  winningOutcomeIndex,
});
const kind = (g: SettleGame, sport: string, stale = false) =>
  decideScheduleSettlement(g, sport, stale).kind;

void test("the higher final score wins, home 0 and away 1", () => {
  assert.deepEqual(decideScheduleSettlement(game(), "basketball", false), resolve(0));
  assert.deepEqual(
    decideScheduleSettlement(game({ homeScore: 2, awayScore: 5 }), "hockey", false),
    resolve(1),
  );
});

void test("overtime, a shootout and extra innings are part of the result", () => {
  for (const [ending, sport] of [
    ["Final/OT", "basketball"],
    ["Final/2OT", "football"],
    ["Final/SO", "hockey"],
    ["Final/10", "baseball"],
    ["Final/13", "baseball"],
  ] as const) {
    assert.deepEqual(
      decideScheduleSettlement(game({ finalDetail: ending }), sport, false),
      resolve(0),
      ending,
    );
  }
});

void test("a soccer game level after regular time pays the draw", () => {
  assert.deepEqual(
    decideScheduleSettlement(game({ homeScore: 1, awayScore: 1 }), "soccer", false),
    resolve(2),
  );
  assert.deepEqual(
    decideScheduleSettlement(game({ homeScore: 2, awayScore: 1 }), "soccer", false),
    resolve(0),
  );
  assert.deepEqual(
    decideScheduleSettlement(game({ homeScore: 0, awayScore: 3 }), "soccer", false),
    resolve(1),
  );
});

void test("a soccer game that went past regular time waits for a person", () => {
  // The stored score includes extra time, and a second leg need not have
  // been level after 90 minutes.
  for (const ending of ["AET", "FT-Pens"]) {
    const action = decideScheduleSettlement(
      game({ homeScore: 2, awayScore: 1, finalDetail: ending }),
      "soccer",
      false,
    );
    assert.equal(action.kind, "wait", ending);
  }
});

void test("a level final score outside soccer is bad data: it waits, it never voids", () => {
  assert.equal(kind(game({ homeScore: 3, awayScore: 3 }), "hockey"), "wait");
  assert.equal(kind(game({ homeScore: 98, awayScore: 98 }), "basketball"), "wait");
});

void test("a forfeit or an unknown ending waits", () => {
  assert.equal(kind(game({ finalDetail: "Final/Forfeit" }), "basketball"), "wait");
  assert.equal(kind(game({ finalDetail: "Suspended" }), "baseball"), "wait");
  // A suspended game is mapped to in progress (not postponed): it waits for its final, never voids.
  assert.equal(
    kind(game({ status: "in_progress", homeScore: 2, awayScore: 1 }), "baseball"),
    "wait",
  );
});

void test("a cancelled or postponed game voids, as the NFL's does", () => {
  assert.equal(kind(game({ status: "cancelled" }), "soccer"), "void");
  assert.equal(
    kind(game({ status: "postponed", homeScore: null, awayScore: null }), "baseball"),
    "void",
  );
});

void test("nothing settles on a game not final, missing a score, or on stale data", () => {
  assert.equal(kind(game({ status: "in_progress" }), "basketball"), "wait");
  assert.equal(
    kind(game({ status: "scheduled", homeScore: null, awayScore: null }), "soccer"),
    "wait",
  );
  assert.equal(kind(game({ awayScore: null }), "basketball"), "wait");
  assert.equal(kind(game({ homeScore: 1.5 }), "soccer"), "wait");
  assert.equal(kind(game(), "basketball", true), "wait");
});

void test("review F-3: a stale stored game never voids", () => {
  const g = game({ status: "postponed", homeScore: null, awayScore: null });
  assert.equal(decideScheduleSettlement(g, "baseball", true).kind, "wait");
  assert.equal(decideScheduleSettlement(g, "baseball", false).kind, "void");
});
