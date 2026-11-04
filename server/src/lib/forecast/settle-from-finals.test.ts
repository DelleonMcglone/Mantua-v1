import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { applyFinals, outcomeFromFinal } from "./settle-from-finals.ts";

void describe("outcomeFromFinal (Task 081)", () => {
  void it("home side wins when the home score is higher; away side the reverse", () => {
    const f = { status: "final", homeScore: 27, awayScore: 19 };
    assert.deepEqual(outcomeFromFinal(0, f), { outcome: 1, voided: false });
    assert.deepEqual(outcomeFromFinal(1, f), { outcome: 0, voided: false });
  });

  void it("a tie voids; a game not yet final or without scores stays open", () => {
    assert.deepEqual(outcomeFromFinal(0, { status: "final", homeScore: 20, awayScore: 20 }), {
      outcome: null,
      voided: true,
    });
    assert.deepEqual(outcomeFromFinal(0, { status: "in_progress", homeScore: 20, awayScore: 3 }), {
      outcome: null,
      voided: false,
    });
    assert.deepEqual(outcomeFromFinal(0, { status: "final", homeScore: null, awayScore: null }), {
      outcome: null,
      voided: false,
    });
  });
});

void describe("applyFinals", () => {
  const finals = new Map([
    ["g1", { status: "final", homeScore: 36, awayScore: 10 }],
    ["g2", { status: "final", homeScore: 30, awayScore: 33 }],
  ]);
  const closings = new Map([["g1", { homeImpliedBps: 5930 }]]);

  void it("settles pending market-less records from the score and keeps settled ones as they are", () => {
    const out = applyFinals(
      [
        rec({ id: "a", providerEventId: "g1", outcomeIndex: 0, outcome: null, closingBps: null }),
        rec({ id: "b", providerEventId: "g2", outcomeIndex: 1, outcome: null, closingBps: null }),
        rec({ id: "c", providerEventId: "g1", outcomeIndex: 0, outcome: 0, closingBps: 4000 }),
        rec({ id: "d", providerEventId: "g9", outcomeIndex: 0, outcome: null, closingBps: null }),
      ],
      finals,
      closings,
    );
    assert.equal(out[0]?.outcome, 1);
    assert.equal(out[0]?.closingBps, 5930);
    assert.equal(out[1]?.outcome, 1); // away side, away won
    assert.equal(out[1]?.closingBps, null);
    assert.equal(out[2]?.outcome, 0); // already settled by the market: untouched
    assert.equal(out[2]?.closingBps, 4000);
    assert.equal(out[3]?.outcome, null); // no final on file
  });

  void it("a settled record whose post-kickoff closing was dropped takes the last pre-kickoff observation (Task 089)", () => {
    const out = applyFinals(
      [
        rec({
          id: "f",
          providerEventId: "g1",
          outcomeIndex: 0,
          outcome: 1,
          closingBps: null,
          closingCapturedAfterKickoff: true,
        }),
      ],
      finals,
      closings,
    );
    assert.equal(out[0]?.outcome, 1);
    assert.equal(out[0]?.closingBps, 5930);
    assert.equal(out[0]?.closingCapturedAfterKickoff, true);
  });

  void it("the closing line flips to the away perspective", () => {
    const out = applyFinals(
      [rec({ id: "e", providerEventId: "g1", outcomeIndex: 1, outcome: null, closingBps: null })],
      finals,
      closings,
    );
    assert.equal(out[0]?.closingBps, 10_000 - 5930);
  });
});
