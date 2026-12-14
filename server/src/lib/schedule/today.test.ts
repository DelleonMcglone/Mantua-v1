import assert from "node:assert/strict";
import { test } from "node:test";

import type { DayCountRow } from "./store.ts";
import { dayEnd, parseDayStart, todayLeagues } from "./today.ts";

const NOW = Date.parse("2026-12-14T03:00:00Z");

void test("a local midnight near now is accepted, in any timezone", () => {
  // Eastern (UTC-5), India (UTC+5:30) and Nepal (UTC+5:45) midnights.
  for (const iso of ["2026-12-13T05:00:00Z", "2026-12-13T18:30:00Z", "2026-12-13T18:15:00Z"]) {
    const ms = Date.parse(iso);
    assert.equal(parseDayStart(String(ms), NOW), ms, iso);
  }
});

void test("anything else is refused", () => {
  const bad: unknown[] = [
    undefined,
    "",
    "today",
    ["1797138000000"],
    String(Date.parse("2026-12-13T05:07:00Z")), // not a quarter hour
    String(Date.parse("2026-12-01T05:00:00Z")), // two weeks back
    String(Date.parse("2026-12-20T05:00:00Z")), // a week on
    "1797138000000.5",
    "-1797138000000",
  ];
  for (const raw of bad) assert.equal(parseDayStart(raw, NOW), null, String(raw));
});

void test("the window is 24 hours", () => {
  assert.equal(dayEnd(1_000) - 1_000, 86_400_000);
});

void test("leagues come out in the registry's order, named, and empty ones are left out", () => {
  const row = (leagueId: string, over: Partial<DayCountRow> = {}): DayCountRow => ({
    leagueId,
    games: 3,
    live: 1,
    finals: 1,
    firstStartsAt: NOW,
    nextStartsAt: NOW + 3_600_000,
    ...over,
  });
  const out = todayLeagues([
    row("epl"),
    row("nba"),
    row("nhl", { games: 0 }),
    row("ncaam", { nextStartsAt: null }),
    row("nfl"),
    row("made-up"),
  ]);
  assert.deepEqual(
    out.map((l) => l.leagueId),
    ["nfl", "nba", "ncaam", "epl"],
  );
  assert.equal(out[0]?.displayName, "NFL");
  assert.equal(out[1]?.displayName, "NBA");
  assert.equal(out[1]?.sportId, "basketball");
  assert.equal(out[1]?.firstStartsAt, "2026-12-14T03:00:00.000Z");
  assert.equal(out[2]?.nextStartsAt, null);
  // Counts and times only.
  assert.equal(/prob|odds|score|team/i.test(JSON.stringify(out)), false);
});
