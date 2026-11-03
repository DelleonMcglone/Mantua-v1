import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { passingVolume, regularSeasonFinals, starterQuarterbackId } from "./roster-rules.ts";

void describe("regularSeasonFinals (Task 084)", () => {
  void it("drops preseason finals, keeps regular and unknown, ignores unplayed", () => {
    const kept = regularSeasonFinals([
      { id: "pre", status: "final", seasonType: "preseason" },
      { id: "reg", status: "final", seasonType: "regular" },
      { id: "unk", status: "final", seasonType: null },
      { id: "nos", status: "final" },
      { id: "live", status: "in_progress", seasonType: "regular" },
    ]).map((e) => e.id);
    assert.deepEqual(kept, ["reg", "unk", "nos"]);
  });
});

void describe("starterQuarterbackId", () => {
  const roster = [
    {
      id: "lock",
      position: "QB",
      seasonStats: { "2026": { passing_attempts: 12, passing_yards: 90 } },
    },
    {
      id: "darnold",
      position: "QB",
      seasonStats: { "2026": { passing_attempts: 240, passing_yards: 1900 } },
    },
    { id: "jsn", position: "WR", seasonStats: { "2026": { receiving_yards: 700 } } },
  ];

  void it("picks the quarterback with the most passing volume", () => {
    assert.equal(starterQuarterbackId(roster), "darnold");
  });

  void it("is null — unknown, not guessed — when no quarterback carries a passing stat", () => {
    assert.equal(
      starterQuarterbackId([
        { id: "a", position: "QB", seasonStats: {} },
        { id: "b", position: "QB" },
      ]),
      null,
    );
    assert.equal(starterQuarterbackId([]), null);
  });

  void it("passingVolume reads nested maps and ignores non-passing keys", () => {
    assert.equal(passingVolume({ "2026": { passAtt: 30, rushing_yards: 400 } }), 30);
    assert.equal(passingVolume({ "2026": { rushing_yards: 400 } }), null);
    assert.equal(passingVolume(null), null);
  });
});
