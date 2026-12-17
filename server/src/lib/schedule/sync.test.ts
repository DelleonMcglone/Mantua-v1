import assert from "node:assert/strict";
import { test } from "node:test";

import type { ScheduleEvent, ScheduleFeed, ScheduleQuery, ScheduleRead } from "./espn-schedule.ts";
import { LEAGUE_REGISTRY, registryLeague, type RegistryLeague } from "./registry.ts";
import type { SeasonFacts } from "./season-state.ts";
import {
  dailyQueries,
  easternDay,
  easternMonth,
  nextSeasonLabel,
  runScheduleSync,
  syncLeagueDaily,
  weekQueries,
  type NextSeason,
  type ScheduleStore,
} from "./sync.ts";

const NOW = Date.parse("2026-12-14T02:00:00Z");
const at = (iso: string): number => Date.parse(iso);
const league = (id: string): RegistryLeague => {
  const l = registryLeague(id);
  if (!l) throw new Error(id);
  return l;
};

function facts(over: Partial<SeasonFacts> = {}): SeasonFacts {
  return {
    seasonLabel: "2026-27",
    seasonYear: 2027,
    startsAt: at("2026-09-30T07:00Z"),
    endsAt: at("2027-06-26T06:59Z"),
    phase: "regular",
    typeName: "Regular Season",
    calendar: { kind: "days", days: [at("2026-10-20T07:00Z"), at("2026-12-14T08:00Z")] },
    fetchedAt: NOW,
    ...over,
  };
}

function game(id: string, iso: string, over: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    providerEventId: id,
    startsAt: at(iso) / 1000,
    status: "scheduled",
    home: { providerId: "1", key: "x:1", name: "Home", abbreviation: "HOM" },
    away: { providerId: "2", key: "x:2", name: "Away", abbreviation: "AWY" },
    seasonType: "regular",
    ...over,
  };
}

function fakeFeed(answer: (query: ScheduleQuery, l: RegistryLeague) => ScheduleRead | Error) {
  const asked: { league: string; query: ScheduleQuery }[] = [];
  const feed: ScheduleFeed = {
    read(l, query) {
      asked.push({ league: l.leagueId, query });
      const a = answer(query, l);
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    },
  };
  return { feed, asked };
}

function fakeStore(inPlay: string[] = []) {
  const saved = {
    games: new Map<string, ScheduleEvent[]>(),
    facts: new Map<string, { facts: SeasonFacts; gamesSynced: boolean }>(),
    next: new Map<string, NextSeason | null>(),
    broadcasts: new Map<string, ScheduleEvent[]>(),
  };
  const store: ScheduleStore = {
    upsertGames(l, events) {
      saved.games.set(l.leagueId, [...events]);
      return Promise.resolve({ inserted: events.length, updated: 0 });
    },
    saveFacts(l, f, gamesSynced) {
      saved.facts.set(l.leagueId, { facts: f, gamesSynced });
      return Promise.resolve();
    },
    saveNextSeason(l, next) {
      saved.next.set(l.leagueId, next);
      return Promise.resolve();
    },
    leaguesInPlay: () => Promise.resolve(inPlay),
    fillBroadcasts(l, events) {
      saved.broadcasts.set(l.leagueId, [...events]);
      return Promise.resolve(events.length);
    },
  };
  return { store, saved };
}

void test("the feed's day and month are US Eastern, not UTC", () => {
  // 02:00 UTC on the 14th is still the evening of the 13th in New York.
  assert.equal(easternDay(NOW), "20261213");
  assert.equal(easternMonth(NOW), "202612");
  assert.equal(easternMonth(NOW, 1), "202701");
  assert.equal(easternMonth(NOW, 13), "202801");
});

void test("the daily questions follow the league's fetch mode", () => {
  assert.deepEqual(dailyQueries(league("nba"), NOW), [{ dates: "202612" }, { dates: "202701" }]);
  const college = dailyQueries(league("ncaam"), NOW);
  assert.equal(college.length, 9);
  assert.deepEqual(college[0], { dates: "20261213" });
  assert.ok(college.some((q) => q["dates"] === "20261212"));
  assert.ok(college.some((q) => q["dates"] === "20261220"));
  assert.deepEqual(dailyQueries(league("ncaaf"), NOW), [{}]);
  assert.deepEqual(dailyQueries(league("nfl"), NOW), [{}]);
});

void test("a weekly league asks for the current week and the one after", () => {
  const f = facts({
    calendar: {
      kind: "sections",
      sections: [
        {
          label: "Regular Season",
          phase: "regular",
          value: "2",
          startsAt: at("2026-08-22T07:00Z"),
          endsAt: at("2026-12-13T07:59Z"),
          entries: [
            {
              label: "Week 15",
              value: "15",
              startsAt: at("2026-12-06T08:00Z"),
              endsAt: at("2026-12-13T07:59Z"),
            },
          ],
        },
        {
          label: "Postseason",
          phase: "postseason",
          value: "3",
          startsAt: at("2026-12-13T08:00Z"),
          endsAt: at("2027-01-28T07:59Z"),
          entries: [
            {
              label: "Bowls",
              value: "1",
              startsAt: at("2026-12-13T08:00Z"),
              endsAt: at("2027-01-28T07:59Z"),
            },
          ],
        },
      ],
    },
  });
  assert.deepEqual(weekQueries(f, NOW), [{ seasontype: "3", week: "1" }]);
});

void test("an active league stores its window of games and clears any next season", async () => {
  const { feed, asked } = fakeFeed((query) => ({
    events:
      query["dates"] === "202612"
        ? [game("a", "2026-12-14T23:00Z")]
        : [game("b", "2027-01-02T23:00Z")],
    facts: facts(),
    delayed: false,
    fetchedAt: 0,
  }));
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("nba"), NOW);
  assert.equal(result.status, "ACTIVE");
  assert.deepEqual(
    asked.map((a) => a.query),
    [{ dates: "202612" }, { dates: "202701" }],
  );
  assert.deepEqual(
    saved.games.get("nba")?.map((e) => e.providerEventId),
    ["a", "b"],
  );
  assert.equal(saved.facts.get("nba")?.gamesSynced, true);
  assert.equal(saved.next.get("nba"), null);
});

void test("between seasons it looks ahead and stops at the first real game", async () => {
  // MLB on 2026-12-13: season over; spring training in February, opener in March.
  const over = facts({
    seasonLabel: "2026",
    seasonYear: 2026,
    endsAt: at("2026-11-12T07:59Z"),
    calendar: { kind: "days", days: [at("2026-11-01T07:00Z")] },
  });
  const next = facts({ seasonLabel: "2027", seasonYear: 2027 });
  const { feed, asked } = fakeFeed((query) => {
    const month = query["dates"];
    if (month === "202702")
      return {
        events: [game("spring", "2027-02-20T18:00Z", { seasonType: "preseason" })],
        facts: next,
        delayed: false,
        fetchedAt: 0,
      };
    if (month === "202703") {
      return {
        events: [
          game("second", "2027-03-25T20:00Z"),
          game("opener", "2027-03-25T00:10Z"),
          game("spring2", "2027-03-01T18:00Z", { seasonType: "preseason" }),
        ],
        facts: next,
        delayed: false,
        fetchedAt: 0,
      };
    }
    return { events: [], facts: over, delayed: false, fetchedAt: 0 };
  });
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("mlb"), NOW);
  assert.equal(result.status, "OFFSEASON");
  assert.deepEqual(
    asked.map((a) => a.query["dates"]),
    ["202612", "202701", "202702", "202703"],
  );
  assert.deepEqual(saved.next.get("mlb"), {
    label: "2027",
    startsAt: at("2027-03-25T00:10Z"),
    source: "espn",
  });
  // The games it saw on the way are stored too, exhibitions included.
  assert.equal(saved.games.get("mlb")?.length, 4);
});

void test("a look-ahead that finds nothing leaves the stored next season alone", async () => {
  const over = facts({ endsAt: at("2026-11-05T07:59Z"), calendar: { kind: "none" } });
  const { feed, asked } = fakeFeed(() => ({
    events: [],
    facts: over,
    delayed: false,
    fetchedAt: 0,
  }));
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("wnba"), NOW);
  assert.equal(result.status, "OFFSEASON");
  assert.equal(asked.length, 7);
  assert.equal(saved.next.has("wnba"), false);
  assert.equal(result.nextSeason, null);
});

void test("a cup between matchdays is not between seasons", async () => {
  // Champions League on 2026-12-13: December's games are all played, the
  // next matchday is in January, and the calendar lists rounds, not days.
  const cup = facts({ calendar: { kind: "sections", sections: [] } });
  const { feed } = fakeFeed((query) => ({
    events:
      query["dates"] === "202612"
        ? [game("played", "2026-12-09T20:00Z", { status: "final" })]
        : [game("next", "2027-01-19T17:45Z")],
    facts: cup,
    delayed: false,
    fetchedAt: 0,
  }));
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("ucl"), NOW);
  assert.equal(result.status, "SEASON_BREAK");
  assert.equal(result.nextSeason, null);
  assert.equal(saved.next.get("ucl"), null);
});

void test("the NFL's season is read but none of its games is written", async () => {
  const { feed } = fakeFeed(() => ({
    events: [game("nfl1", "2026-12-14T18:00Z")],
    facts: facts(),
    delayed: false,
    fetchedAt: 0,
  }));
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("nfl"), NOW);
  assert.equal(result.games, 0);
  assert.equal(saved.games.has("nfl"), false);
  assert.equal(saved.facts.get("nfl")?.gamesSynced, false);
});

void test("the NFL's national networks are set on its stored games, nothing else (P89)", async () => {
  const listed = { ...game("nfl1", "2026-12-14T18:00Z"), broadcast: "ESPN/ABC" };
  const { feed } = fakeFeed(() => ({
    events: [listed, game("nfl2", "2026-12-14T18:00Z")],
    facts: facts(),
    delayed: false,
    fetchedAt: 0,
  }));
  const { store, saved } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("nfl"), NOW);
  assert.equal(saved.games.has("nfl"), false);
  assert.deepEqual(
    saved.broadcasts.get("nfl")?.map((e) => [e.providerEventId, e.broadcast]),
    [["nfl1", "ESPN/ABC"]],
  );
  assert.equal(result.broadcastsFilled, 1);
  // A schedule league never takes this path.
  await syncLeagueDaily(feed, store, league("nba"), NOW);
  assert.equal(saved.broadcasts.has("nba"), false);
});

void test("one failed window is counted, not fatal; no season at all is", async () => {
  const { feed } = fakeFeed((query) =>
    query["dates"] === "202701"
      ? new Error("down")
      : { events: [game("a", "2026-12-14T23:00Z")], facts: facts(), delayed: false, fetchedAt: 0 },
  );
  const { store } = fakeStore();
  const result = await syncLeagueDaily(feed, store, league("nba"), NOW);
  assert.equal(result.failedCalls, 1);
  assert.equal(result.games, 1);
  const dead = fakeFeed(() => ({ events: [], facts: null, delayed: false, fetchedAt: 0 }));
  await assert.rejects(syncLeagueDaily(dead.feed, store, league("nba"), NOW));
});

void test("a daily run covers every registry league and isolates a failing one", async () => {
  const { feed } = fakeFeed((_q, l) =>
    l.leagueId === "nhl"
      ? new Error("nhl down")
      : {
          events: [game(`${l.leagueId}-1`, "2026-12-14T23:00Z")],
          facts: facts(),
          delayed: false,
          fetchedAt: 0,
        },
  );
  const { store, saved } = fakeStore();
  const run = await runScheduleSync(feed, store, "daily", NOW);
  assert.equal(run.results.length, LEAGUE_REGISTRY.length - 1);
  assert.deepEqual(Object.keys(run.errors), ["nhl"]);
  assert.equal(saved.games.has("nhl"), false);
  assert.equal(saved.games.has("nfl"), false);
});

void test("a live run reads only leagues with a game on, and only today", async () => {
  const { feed, asked } = fakeFeed(() => ({
    events: [game("a", "2026-12-14T01:00Z", { status: "in_progress" })],
    facts: facts(),
    delayed: false,
    fetchedAt: 0,
  }));
  // "nfl" in the list is ignored: its games belong to the NFL pipeline.
  const { store, saved } = fakeStore(["nba", "nfl"]);
  const run = await runScheduleSync(feed, store, "live", NOW);
  assert.deepEqual(asked, [{ league: "nba", query: { dates: "20261213" } }]);
  assert.equal(run.results.length, 1);
  assert.equal(saved.games.get("nba")?.length, 1);
  const quiet = fakeFeed(() => new Error("must not be called"));
  const none = await runScheduleSync(quiet.feed, fakeStore([]).store, "live", NOW);
  assert.equal(none.results.length, 0);
  assert.equal(quiet.asked.length, 0);
});

void test("the next season's name keeps a stage name that says something", () => {
  assert.equal(nextSeasonLabel(facts({ seasonLabel: "2027", typeName: "Regular Season" })), "2027");
  assert.equal(
    nextSeasonLabel(facts({ seasonLabel: "2027", seasonYear: 2027, typeName: "Sprint Season" })),
    "2027 Sprint Season",
  );
  assert.equal(
    nextSeasonLabel(facts({ seasonLabel: "2027", seasonYear: 2027, typeName: "2027-28 LALIGA" })),
    "2027-28 LALIGA",
  );
});
