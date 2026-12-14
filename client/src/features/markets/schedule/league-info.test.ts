import assert from "node:assert/strict";
import { test } from "node:test";

import { scheduleChangeLine } from "./league-info.ts";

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
