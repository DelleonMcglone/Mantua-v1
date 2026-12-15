import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drawLegName, legCandidatesFrom, type LegRow } from "./combo-read.ts";
import { comboLabel, validateLegs } from "./combo-rules.ts";

/** D-183 — a combo leg may be the Draw of a soccer game. */

const NOW = 1_800_000_000;
const row = (over: Partial<LegRow>): LegRow => ({
  marketId: "0xa",
  providerEventId: "1",
  outcomeIndex: 0,
  marketState: "OPEN",
  eventStatus: "scheduled",
  startsAt: new Date((NOW + 3600) * 1000),
  lastPolledAt: null,
  homeTeam: "Liverpool",
  awayTeam: "Everton",
  league: "epl",
  ...over,
});
const priced = new Map([
  ["0xa", 2900],
  ["0xb", 3100],
  ["0xc", 4700],
]);
const candidates = (rows: LegRow[]) => legCandidatesFrom(rows, priced, () => false);
const opts = { maxLegs: 8, nowSeconds: NOW };

void describe("legCandidatesFrom with a Draw leg", () => {
  void it("keeps the NFL's naming for a team leg", () => {
    const [home, away] = candidates([row({}), row({ marketId: "0xb", outcomeIndex: 1 })]);
    assert.deepEqual(
      [home.teamName, home.opponentName, home.outcomeIndex],
      ["Liverpool", "Everton", 0],
    );
    assert.deepEqual(
      [away.teamName, away.opponentName, away.outcomeIndex],
      ["Everton", "Liverpool", 1],
    );
  });

  void it("names a Draw leg for its game, with no opponent", () => {
    const [draw] = candidates([row({ outcomeIndex: 2 })]);
    assert.equal(draw.outcomeIndex, 2);
    assert.equal(draw.teamName, "Draw (Liverpool v Everton)");
    assert.equal(draw.teamName, drawLegName("Liverpool", "Everton"));
    assert.equal(draw.opponentName, "");
  });

  void it("lets two Draws from two games sit in one combo", () => {
    const legs = candidates([
      row({ outcomeIndex: 2 }),
      row({
        marketId: "0xb",
        providerEventId: "2",
        outcomeIndex: 2,
        homeTeam: "Arsenal",
        awayTeam: "Chelsea",
      }),
    ]);
    assert.deepEqual(validateLegs(legs, opts), []);
    assert.equal(comboLabel(legs), "Draw (Liverpool v Everton) + Draw (Arsenal v Chelsea)");
  });

  void it("still refuses a Draw and a side of the same game", () => {
    const legs = candidates([row({ outcomeIndex: 2 }), row({ marketId: "0xc", outcomeIndex: 0 })]);
    const v = validateLegs(legs, opts);
    assert.deepEqual(
      v.map((x) => x.code),
      ["same_event"],
    );
    assert.match(v[0]?.detail ?? "", /play each other/);
  });
});
