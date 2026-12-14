import assert from "node:assert/strict";
import { test } from "node:test";

import { endingWords, finalLabel, liveWords, scheduleChangeLine } from "./league-info.ts";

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

void test("a live game's short codes read in plain words; the rest is kept", () => {
  assert.equal(liveWords("HT"), "Half time");
  assert.equal(liveWords("Top 7th"), "Top of the 7th");
  assert.equal(liveWords("Bot 9th"), "Bottom of the 9th");
  assert.equal(liveWords("Mid 5th"), "Middle of the 5th");
  assert.equal(liveWords("End 1st"), "End of the 1st");
  for (const kept of ["End of 2nd", "5:12 - 3rd", "69'", "90'+3'", "Halftime", "OT"]) {
    assert.equal(liveWords(kept), kept);
  }
});

void test("endings as the feed wrote them on real games read in plain words", () => {
  // Seen on ESPN's scoreboards: NHL and NBA overtime and shootouts (Dec
  // 2026), a League Cup tie on penalties (Oct 28, 2026), MLB extra innings
  // (Sep 15 and 16, 2026).
  const seen: [string, string][] = [
    ["Final/OT", "Final, overtime"],
    ["Final/SO", "Final, shootout"],
    ["FT-Pens", "Final, penalties"],
    ["Final/10", "Final, 10 innings"],
    ["Final/11", "Final, 11 innings"],
    ["Final/13", "Final, 13 innings"],
  ];
  for (const [feed, plain] of seen) assert.equal(finalLabel(feed), plain);
});
