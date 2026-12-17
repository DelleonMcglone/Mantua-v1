import assert from "node:assert/strict";
import { test } from "node:test";

import type { ScheduleEvent, ScheduleFeed, ScheduleQuery } from "./espn-schedule.ts";
import { HistoryRangeError, historyQueries, runHistory } from "./history.ts";
import { registryLeague, type RegistryLeague } from "./registry.ts";

function league(id: string): RegistryLeague {
  const l = registryLeague(id);
  assert.ok(l, id);
  return l;
}

function event(id: string, startsAt: string): ScheduleEvent {
  return {
    providerEventId: id,
    startsAt: Date.parse(startsAt) / 1000,
    status: "final",
    home: { providerId: "1", key: "nba:BOS", name: "Boston Celtics", abbreviation: "BOS" },
    away: { providerId: "2", key: "nba:NY", name: "New York Knicks", abbreviation: "NY" },
    seasonType: "regular",
  };
}

void test("a monthly league is asked one call per month, across a year end", () => {
  assert.deepEqual(
    historyQueries(league("nba"), { kind: "months", from: "202611", to: "202701" }),
    [{ dates: "202611" }, { dates: "202612" }, { dates: "202701" }],
  );
});

void test("college basketball is asked a day at a time, one month per run", () => {
  const feb = historyQueries(league("ncaam"), { kind: "months", from: "202602", to: "202602" });
  assert.equal(feb.length, 28);
  assert.deepEqual(feb[0], { dates: "20260201" });
  assert.deepEqual(feb.at(-1), { dates: "20260228" });
  assert.equal(
    historyQueries(league("ncaaw"), { kind: "months", from: "202412", to: "202412" }).length,
    31,
  );
  assert.throws(
    () => historyQueries(league("ncaam"), { kind: "months", from: "202601", to: "202602" }),
    HistoryRangeError,
  );
});

void test("college football is asked by season, week by week, then the postseason", () => {
  const q = historyQueries(league("ncaaf"), { kind: "season", year: "2025" });
  assert.equal(q.length, 17);
  assert.deepEqual(q[0], { dates: "2025", seasontype: "2", week: "1" });
  assert.deepEqual(q.at(-1), { dates: "2025", seasontype: "3", week: "1" });
  assert.throws(
    () => historyQueries(league("ncaaf"), { kind: "months", from: "202510", to: "202510" }),
    HistoryRangeError,
  );
});

void test("a range that does not fit is refused before any call", () => {
  const nba = league("nba");
  assert.throws(
    () => historyQueries(nba, { kind: "months", from: "202613", to: "202701" }),
    HistoryRangeError,
  );
  assert.throws(
    () => historyQueries(nba, { kind: "months", from: "202701", to: "202612" }),
    HistoryRangeError,
  );
  assert.throws(
    () => historyQueries(nba, { kind: "months", from: "201001", to: "202612" }),
    HistoryRangeError,
  );
  assert.throws(() => historyQueries(nba, { kind: "season", year: "2025" }), HistoryRangeError);
  // The NFL's games belong to its own pipeline.
  assert.throws(
    () => historyQueries(league("nfl"), { kind: "months", from: "202611", to: "202611" }),
    HistoryRangeError,
  );
});

void test("a run stores what it read, skips a failed month, and touches nothing but games", async () => {
  const asked: ScheduleQuery[] = [];
  const feed: ScheduleFeed = {
    read(_l, query) {
      asked.push(query);
      if (query["dates"] === "202611") return Promise.reject(new Error("down"));
      if (query["dates"] === "202612") {
        return Promise.resolve({
          events: [event("stale", "2026-12-05T00:00Z")],
          facts: null,
          delayed: true,
          fetchedAt: 0,
        });
      }
      return Promise.resolve({
        events: [
          event("a", "2026-10-22T23:30Z"),
          event("b", "2026-10-30T00:00Z"),
          event("a", "2026-10-22T23:30Z"),
        ],
        facts: null,
        delayed: false,
        fetchedAt: 0,
      });
    },
  };
  const stored: ScheduleEvent[] = [];
  const result = await runHistory(
    feed,
    {
      upsertGames: (_l, events) => {
        stored.push(...events);
        return Promise.resolve({ inserted: events.length, updated: 0 });
      },
    },
    league("nba"),
    { kind: "months", from: "202610", to: "202612" },
  );
  assert.equal(asked.length, 3);
  assert.deepEqual(
    stored.map((e) => e.providerEventId),
    ["a", "b"],
  );
  assert.deepEqual(
    {
      calls: result.calls,
      failed: result.failedCalls,
      games: result.games,
      inserted: result.inserted,
    },
    { calls: 3, failed: 2, games: 2, inserted: 2 },
  );
  assert.equal(result.from, "2026-10-22T23:30:00.000Z");
  assert.equal(result.to, "2026-10-30T00:00:00.000Z");
});
