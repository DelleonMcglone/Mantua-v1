import assert from "node:assert/strict";
import { test } from "node:test";

import { schedulePublicSlate } from "./slate-read.ts";
import type { ScheduleSlateRow } from "./store.ts";

const NOW = Date.parse("2026-12-14T02:00:00Z");

function row(over: Partial<ScheduleSlateRow> = {}): ScheduleSlateRow {
  return {
    providerEventId: "401878746",
    startsAt: new Date("2026-12-19T15:00:00Z"),
    status: "scheduled",
    homeTeam: "Arsenal",
    awayTeam: "AFC Bournemouth",
    homeTeamKey: "epl:359",
    awayTeamKey: "epl:349",
    homeScore: null,
    awayScore: null,
    lastPolledAt: new Date(NOW - 3_600_000),
    homeLogo: "https://a.espncdn.com/i/teamlogos/soccer/500/359.png",
    awayLogo: null,
    homeOpeningProbability: null,
    homeAbbreviation: "ARS",
    awayAbbreviation: "BOU",
    ...over,
  };
}

void test("a team keyed by id shows its abbreviation, not the id", () => {
  const slate = schedulePublicSlate("epl", { events: [row()], dataAsOf: NOW - 3_600_000 }, NOW);
  assert.equal(slate.league, "epl");
  assert.equal(slate.events[0]?.home.abbreviation, "ARS");
  assert.equal(slate.events[0]?.away.abbreviation, "BOU");
  assert.equal(slate.events[0]?.home.key, "epl:359");
});

void test("no game of a schedule league carries a probability", () => {
  const slate = schedulePublicSlate("epl", { events: [row()], dataAsOf: NOW }, NOW);
  assert.equal("homeWinProbabilityBps" in (slate.events[0] ?? {}), false);
  assert.equal(slate.events[0]?.liveOdds, undefined);
});

void test("a daily sync is fresh on a quiet day and stale during a game", () => {
  const dayOld = NOW - 20 * 60 * 60_000;
  assert.equal(
    schedulePublicSlate("epl", { events: [row()], dataAsOf: dayOld }, NOW).delayed,
    false,
  );
  const live = row({ status: "in_progress", startsAt: new Date(NOW - 3_600_000) });
  assert.equal(schedulePublicSlate("epl", { events: [live], dataAsOf: dayOld }, NOW).delayed, true);
  assert.equal(schedulePublicSlate("epl", { events: [], dataAsOf: null }, NOW).delayed, true);
});
