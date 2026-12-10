/**
 * Task 115 — the NFL's 32 teams in 8 divisions of 4, keyed the way the
 * canonical tables key them (Sportradar spellings: WAS, JAC, LA).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { conferenceOf, divisionOf, NFL_DIVISIONS } from "./nfl-divisions.ts";
import { teamKey } from "../sports/provider.ts";

void describe("NFL_DIVISIONS", () => {
  void it("holds 32 distinct teams, 4 per division, 16 per conference", () => {
    const all = Object.values(NFL_DIVISIONS).flat();
    assert.equal(all.length, 32);
    assert.equal(new Set(all).size, 32);
    for (const teams of Object.values(NFL_DIVISIONS)) assert.equal(teams.length, 4);
    assert.equal(all.filter((k) => conferenceOf(k) === "AFC").length, 16);
  });
  void it("uses the canonical keys every provider spelling maps to", () => {
    for (const abbr of ["WSH", "JAX", "LAR", "KC", "LAC"]) {
      assert.notEqual(divisionOf(teamKey("nfl", abbr)), null, abbr);
    }
    assert.equal(divisionOf("nfl:KC"), "AFC West");
    assert.equal(conferenceOf("nfl:SEA"), "NFC");
  });
  void it("answers null for a key it does not know", () => {
    assert.equal(divisionOf("wnba:LV"), null);
    assert.equal(conferenceOf("nfl:XYZ"), null);
  });
});
