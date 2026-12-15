import assert from "node:assert/strict";
import { test } from "node:test";

import { scheduleChangeNote, schedulePublicSlate } from "./slate-read.ts";
import type { RecentChange, ScheduleSlateRow } from "./store.ts";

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

const SAT = Date.parse("2026-12-19T15:00:00Z");
const SUN = Date.parse("2026-12-20T16:30:00Z");

function change(over: Partial<RecentChange> = {}): RecentChange {
  return {
    providerEventId: "401878746",
    kind: "rescheduled",
    oldStartsAt: new Date(SAT),
    newStartsAt: new Date(SUN),
    detectedAt: new Date(NOW - 3_600_000),
    ...over,
  };
}

void test("a moved game says when it was first due", () => {
  assert.deepEqual(scheduleChangeNote("scheduled", SUN, [change()]), {
    kind: "rescheduled",
    previousStartsAt: SAT / 1000,
    detectedAt: (NOW - 3_600_000) / 1000,
  });
  // Two moves read as one: the start before the first of them.
  const mon = SUN + 86_400_000;
  const twice = [change(), change({ oldStartsAt: new Date(SUN), newStartsAt: new Date(mon) })];
  assert.equal(scheduleChangeNote("scheduled", mon, twice)?.previousStartsAt, SAT / 1000);
});

void test("a game moved and moved back, or no longer to be played, has no note", () => {
  const back = [change(), change({ oldStartsAt: new Date(SUN), newStartsAt: new Date(SAT) })];
  assert.equal(scheduleChangeNote("scheduled", SAT, back), null);
  assert.equal(scheduleChangeNote("scheduled", SAT, []), null);
  for (const status of ["in_progress", "final", "postponed", "cancelled"]) {
    assert.equal(scheduleChangeNote(status, SUN, [change()]), null, status);
  }
});

void test("a postponed game that is back on says so, with its old start if it moved", () => {
  const off = change({ kind: "postponed", newStartsAt: new Date(SAT) });
  const on = change({ kind: "resumed", newStartsAt: new Date(SAT) });
  assert.deepEqual(scheduleChangeNote("scheduled", SAT, [off, on]), {
    kind: "resumed",
    detectedAt: (NOW - 3_600_000) / 1000,
  });
  assert.equal(scheduleChangeNote("scheduled", SUN, [off, on])?.kind, "rescheduled");
});

void test("the slate carries the note on the game it belongs to, and only there", () => {
  const moved = row({ startsAt: new Date(SUN) });
  const other = row({ providerEventId: "2" });
  const slate = schedulePublicSlate("epl", { events: [moved, other], dataAsOf: NOW }, NOW, [
    change(),
  ]);
  const [a, b] = JSON.parse(JSON.stringify(slate.events)) as (
    | Record<string, unknown>
    | undefined
  )[];
  assert.deepEqual(a?.["scheduleChange"], {
    kind: "rescheduled",
    previousStartsAt: SAT / 1000,
    detectedAt: (NOW - 3_600_000) / 1000,
  });
  assert.equal(b !== undefined && "scheduleChange" in b, false);
  assert.equal(JSON.stringify(slate).includes("robab"), false);
});

void test("a game with no time announced says so, and a started one never does", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("mlb", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      timeTbd?: boolean;
    };
  assert.equal(read({ timeTbd: true }).timeTbd, true);
  assert.equal("timeTbd" in read({ timeTbd: false }), false);
  assert.equal("timeTbd" in read({}), false);
  assert.equal("timeTbd" in read({ timeTbd: true, status: "final" }), false);
});

void test("a ranked college side carries its ranking, and an unranked one carries none", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("ncaam", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      home: { rank?: number; name: string };
      away: { rank?: number };
    };
  const game = read({ homeRank: 4, awayRank: null });
  assert.equal(game.home.rank, 4);
  assert.equal("rank" in game.away, false);
  assert.equal("rank" in read({}).home, false);
  assert.equal("rank" in read({ homeRank: 99 }).home, false);
  // Still a fact about the game, not a forecast.
  assert.equal(JSON.stringify(game).includes("robab"), false);
});

void test("a game that belongs to an event carries its name, and an ordinary game carries none", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("ncaaf", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      note?: string;
    };
  assert.equal(read({ eventNote: "Rose Bowl Game" }).note, "Rose Bowl Game");
  assert.equal("note" in read({ eventNote: null }), false);
  assert.equal("note" in read({}), false);
});

void test("a game still to be played or under way says where it is shown; a finished one does not", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("ncaaf", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      broadcast?: string;
    };
  assert.equal(read({ broadcast: "ABC, ESPN" }).broadcast, "ABC, ESPN");
  assert.equal(read({ broadcast: "ABC", status: "in_progress" }).broadcast, "ABC");
  assert.equal("broadcast" in read({ broadcast: "ABC", status: "final" }), false);
  assert.equal("broadcast" in read({ broadcast: null }), false);
});

void test("a game at a neutral site says so, finished or not; one at a side's own ground does not", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("ncaaf", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      neutralSite?: boolean;
    };
  assert.equal(read({ neutralSite: true }).neutralSite, true);
  assert.equal(read({ neutralSite: true, status: "final" }).neutralSite, true);
  assert.equal("neutralSite" in read({ neutralSite: false }), false);
  assert.equal("neutralSite" in read({ neutralSite: null }), false);
  assert.equal("neutralSite" in read({}), false);
});

void test("a game being played says where it stands; a game that is not does not", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("nhl", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      liveDetail?: string;
    };
  assert.equal(read({ status: "in_progress", liveDetail: "End of 2nd" }).liveDetail, "End of 2nd");
  // A stale value on a row that is no longer in play is not shown.
  assert.equal("liveDetail" in read({ status: "final", liveDetail: "End of 3rd" }), false);
  assert.equal("liveDetail" in read({ status: "scheduled", liveDetail: "x" }), false);
  assert.equal("liveDetail" in read({ status: "in_progress", liveDetail: null }), false);
  assert.equal("liveDetail" in read({ status: "in_progress" }), false);
});

void test("only a finished game says how it ended", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("nhl", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      finalDetail?: string;
    };
  assert.equal(read({ status: "final", finalDetail: "Final/OT" }).finalDetail, "Final/OT");
  assert.equal("finalDetail" in read({ status: "in_progress", finalDetail: "Final/OT" }), false);
  assert.equal("finalDetail" in read({ status: "final", finalDetail: null }), false);
});

void test("a finished game settled on penalties serves both shootout scores; others none", () => {
  const read = (over: Partial<ScheduleSlateRow>) =>
    schedulePublicSlate("epl", { events: [row(over)], dataAsOf: NOW }, NOW).events[0] as {
      homeShootout?: number;
      awayShootout?: number;
    };
  const pens = read({ status: "final", homeShootout: 4, awayShootout: 3 });
  assert.equal(pens.homeShootout, 4);
  assert.equal(pens.awayShootout, 3);
  assert.equal(
    "homeShootout" in read({ status: "final", homeShootout: 4, awayShootout: null }),
    false,
  );
  assert.equal(
    "homeShootout" in read({ status: "in_progress", homeShootout: 4, awayShootout: 3 }),
    false,
  );
});

void test("a stored sportsbook line is served as a reference, with what is left as away", () => {
  const at = new Date(NOW - 60_000);
  const slate = schedulePublicSlate(
    "epl",
    {
      events: [row({ lineHomeBps: 4300, lineDrawBps: 2700, lineBook: "DraftKings", lineAt: at })],
      dataAsOf: NOW,
    },
    NOW,
  );
  const game = slate.events[0] as { referenceLine?: unknown; liveOdds?: unknown };
  assert.deepEqual(game.referenceLine, {
    homeBps: 4300,
    drawBps: 2700,
    awayBps: 3000,
    book: "DraftKings",
    at: Math.floor(at.getTime() / 1000),
  });
  // A reference is not a market: nothing marks the game as tradable.
  assert.equal(game.liveOdds, undefined);
  assert.equal("homeWinProbabilityBps" in game, false);
});

void test("a game with no stored line serves none", () => {
  const slate = schedulePublicSlate("nba", { events: [row()], dataAsOf: NOW }, NOW);
  assert.equal("referenceLine" in (slate.events[0] ?? {}), false);
});
