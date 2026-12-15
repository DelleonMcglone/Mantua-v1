import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { scheduleSides, isThreeWayLeague } = await import("./paper-store.ts");

const line = { status: "scheduled", lineHomeBps: 4700, lineDrawBps: 2900 };

describe("scheduleSides (D-183)", () => {
  it("leaves the NFL alone: it keeps its own line", () => {
    assert.deepEqual(scheduleSides("nfl", line), {});
  });

  it("gives a soccer game three prices from its stored line", () => {
    assert.equal(isThreeWayLeague("epl"), true);
    assert.deepEqual(scheduleSides("epl", line), {
      threeWay: true,
      lineBps: { 0: 4700, 1: 2400, 2: 2900 },
    });
  });

  it("gives a two-outcome sport the home price and its complement", () => {
    assert.equal(isThreeWayLeague("nba"), false);
    assert.deepEqual(scheduleSides("nba", { ...line, lineHomeBps: 6200, lineDrawBps: null }), {
      threeWay: false,
      lineBps: { 0: 6200, 1: 3800, 2: null },
    });
  });

  it("has no line once the game has started: the stored line is the pregame one", () => {
    const none = { 0: null, 1: null, 2: null };
    assert.deepEqual(scheduleSides("nba", { ...line, status: "in_progress" }).lineBps, none);
  });

  it("has no line when a soccer game's draw price is missing, or the numbers do not add up", () => {
    const none = { 0: null, 1: null, 2: null };
    assert.deepEqual(scheduleSides("epl", { ...line, lineDrawBps: null }).lineBps, none);
    assert.deepEqual(scheduleSides("epl", { ...line, lineHomeBps: null }).lineBps, none);
    assert.deepEqual(scheduleSides("epl", { ...line, lineHomeBps: 8000 }).lineBps, none);
  });
});
