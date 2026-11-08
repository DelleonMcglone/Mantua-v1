import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { freeReads, paidKeywords, researchPlan } from "./research-plan.ts";

const base = {
  team: "Seattle Seahawks",
  opponent: "Arizona Cardinals",
  unresolved: [] as string[],
  drivers: [] as string[],
  dataQualityReasons: [] as string[],
  poolOpen: false,
};

describe("research plan (Task 112) — every open question has a free read and a paid fallback", () => {
  it("a quarterback on the report → both injury reports free, injury news paid", () => {
    const plan = researchPlan({ ...base, unresolved: ["Starting quarterback confirmation"] });
    assert.equal(plan[0]?.question, "Who starts at quarterback?");
    assert.deepEqual(
      plan[0]?.free.map((f) => [f.tool, f.args["team"]]),
      [
        ["get_player_injury_status", "Seattle Seahawks"],
        ["get_player_injury_status", "Arizona Cardinals"],
      ],
    );
    assert.equal(plan[0]?.paid[0]?.keyword, "NFL injury news");
  });

  it("injuries as the top driver → has the market priced them, via Polymarket and Kalshi and recent form", () => {
    const plan = researchPlan({
      ...base,
      unresolved: ["Whether the book has priced the listed absences"],
      drivers: ["injuries", "venue"],
    });
    const q = plan.find((s) => s.question.startsWith("Has the market"));
    assert.ok(q);
    assert.equal(q.free[0]?.tool, "mantua_prediction_market_prices");
    assert.equal(q.paid[0]?.keyword, "NFL odds line movement");
  });

  it("line movement → the venues, plus the pool history only when a pool exists", () => {
    const without = researchPlan({ ...base, unresolved: ["Line movement since open"] });
    assert.deepEqual(
      without[0]?.free.map((f) => f.tool),
      ["mantua_prediction_market_prices"],
    );
    const withPool = researchPlan({
      ...base,
      unresolved: ["Line movement since open"],
      poolOpen: true,
      marketId: "0xabc",
    });
    assert.deepEqual(
      withPool[0]?.free.map((f) => f.tool),
      ["mantua_prediction_market_prices", "get_market_history"],
    );
  });

  it("team-strength drivers → stats, form and standings; head-to-head → the meetings", () => {
    const plan = researchPlan({ ...base, drivers: ["season record", "head-to-head"] });
    assert.deepEqual(
      plan.map((s) => s.question),
      ["Is the team-strength read right?", "Is the head-to-head sample recent enough to matter?"],
    );
    assert.equal(plan[0]?.free.length, 5);
    assert.equal(plan[1]?.paid.length, 0);
  });

  it("data-quality reasons add their own questions; nothing open → a general inputs check", () => {
    const plan = researchPlan({
      ...base,
      dataQualityReasons: ["standings missing for a side", "no open injury report ingested"],
    });
    assert.deepEqual(
      plan.map((s) => s.question),
      ["What are the standings?", "Is anyone actually hurt?"],
    );
    const none = researchPlan(base);
    assert.equal(none.length, 1);
    assert.match(none[0]?.question ?? "", /contradict the estimate/);
  });

  it("free reads are deduplicated across questions and paid keywords are capped", () => {
    const plan = researchPlan({
      ...base,
      unresolved: [
        "Starting quarterback confirmation",
        "Whether the book has priced the listed absences",
        "Line movement since open",
      ],
      drivers: ["injuries", "season record"],
      dataQualityReasons: ["no open injury report ingested"],
    });
    const reads = freeReads(plan);
    const keys = reads.map((f) => `${f.tool}:${JSON.stringify(f.args)}`);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(reads.filter((f) => f.tool === "mantua_prediction_market_prices").length, 1);
    assert.equal(paidKeywords(plan, 2).length, 2);
    assert.ok(paidKeywords(plan).length <= 3);
  });
});
