import assert from "node:assert/strict";
import { test } from "node:test";

import { diffSchedule, type StoredGame } from "./changes.ts";
import type { ScheduleEvent } from "./espn-schedule.ts";

const START = Date.parse("2026-12-20T00:00:00Z");

function stored(over: Partial<StoredGame> = {}): Map<string, StoredGame> {
  const g: StoredGame = {
    providerEventId: "1",
    startsAt: START,
    status: "scheduled",
    homeTeamKey: "nba:BOS",
    awayTeamKey: "nba:NY",
    ...over,
  };
  return new Map([[g.providerEventId, g]]);
}

function incoming(over: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    providerEventId: "1",
    startsAt: START / 1000,
    status: "scheduled",
    home: { key: "nba:BOS", name: "Boston Celtics", abbreviation: "BOS" },
    away: { key: "nba:NY", name: "New York Knicks", abbreviation: "NY" },
    seasonType: "regular",
    ...over,
  } as ScheduleEvent;
}

void test("an unchanged game, a new game and a finished game are not changes", () => {
  assert.deepEqual(diffSchedule(stored(), [incoming()]), []);
  assert.deepEqual(diffSchedule(new Map(), [incoming()]), []);
  assert.deepEqual(diffSchedule(stored(), [incoming({ status: "in_progress" })]), []);
  assert.deepEqual(
    diffSchedule(stored({ status: "in_progress" }), [incoming({ status: "final" })]),
    [],
  );
});

void test("a moved start is a reschedule; a few minutes is not", () => {
  const [c] = diffSchedule(stored(), [incoming({ startsAt: START / 1000 + 86_400 })]);
  assert.equal(c.kind, "rescheduled");
  assert.equal(c.oldStartsAt, START);
  assert.equal(c.newStartsAt, START + 86_400_000);
  assert.deepEqual(diffSchedule(stored(), [incoming({ startsAt: START / 1000 + 300 })]), []);
  // A final whose stored start is corrected is not a reschedule.
  assert.deepEqual(
    diffSchedule(stored({ status: "final" }), [
      incoming({ status: "final", startsAt: START / 1000 + 3600 }),
    ]),
    [],
  );
});

void test("postponed and cancelled are logged once, when the status changes", () => {
  assert.equal(diffSchedule(stored(), [incoming({ status: "postponed" })])[0]?.kind, "postponed");
  assert.equal(diffSchedule(stored(), [incoming({ status: "cancelled" })])[0]?.kind, "cancelled");
  assert.deepEqual(
    diffSchedule(stored({ status: "postponed" }), [incoming({ status: "postponed" })]),
    [],
  );
});

void test("a postponed game that is back on is logged as resumed, with its new start", () => {
  const [c] = diffSchedule(stored({ status: "postponed" }), [
    incoming({ startsAt: START / 1000 + 7 * 86_400 }),
  ]);
  assert.equal(c.kind, "resumed");
  assert.equal(c.newStartsAt, START + 7 * 86_400_000);
});

void test("an unclear status and a row with different sides change nothing", () => {
  assert.deepEqual(
    diffSchedule(stored(), [incoming({ status: "unknown", startsAt: START / 1000 + 86_400 })]),
    [],
  );
  assert.deepEqual(
    diffSchedule(stored({ homeTeamKey: "nba:NY", awayTeamKey: "nba:BOS" }), [
      incoming({ status: "postponed" }),
    ]),
    [],
  );
});
