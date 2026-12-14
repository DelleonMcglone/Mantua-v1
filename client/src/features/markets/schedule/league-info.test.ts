import assert from "node:assert/strict";
import { test } from "node:test";

import { endingWords, finalLabel, scheduleChangeLine } from "./league-info.ts";

void test("a moved game says when it was first due", () => {
  const was = Date.parse("2026-12-19T15:00:00Z") / 1000;
  assert.equal(
    scheduleChangeLine({ kind: "rescheduled", previousStartsAt: was }, "en-US", "America/New_York"),
    "Time changed. Was Sat, Dec 19, 10:00 AM.",
  );
});

void test("a postponed game back at its first time says it is back on", () => {
  assert.equal(scheduleChangeLine({ kind: "resumed" }, "en-US"), "Back on.");
});

void test("a finished game's label says when it went past regular time", () => {
  assert.equal(finalLabel("Final/OT"), "Final, overtime");
  assert.equal(finalLabel("Final/2OT"), "Final, 2 overtimes");
  assert.equal(finalLabel("Final/SO"), "Final, shootout");
  assert.equal(finalLabel("Final/10"), "Final, 10 innings");
  assert.equal(finalLabel("AET"), "Final, extra time");
  assert.equal(finalLabel("FT-Pens"), "Final, penalties");
  for (const plain of [undefined, "", "Final", "Something new"]) {
    assert.equal(finalLabel(plain), "Final");
  }
});

void test("how a game ended, in plain words, or nothing", () => {
  assert.equal(endingWords("Final/OT"), "overtime");
  assert.equal(endingWords("Final/SO"), "shootout");
  assert.equal(endingWords("Final"), null);
  assert.equal(endingWords(undefined), null);
});
