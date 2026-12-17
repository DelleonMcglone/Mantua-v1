import assert from "node:assert/strict";
import { test } from "node:test";

import {
  finalEnding,
  parseFinalDetail,
  shootoutScore,
  mapScheduleStatus,
  daysExcept,
  parseCalendar,
  parseScheduleEvents,
  parseSeasonFacts,
  scoreboardPath,
} from "./espn-schedule.ts";
import { registryLeague, type RegistryLeague } from "./registry.ts";

const league = (id: string): RegistryLeague => {
  const l = registryLeague(id);
  if (!l) throw new Error(id);
  return l;
};

function game(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "401878746",
    date: "2026-12-13T14:00Z",
    season: { year: 2026, type: 14308, slug: "2026-27-english-premier-league" },
    competitions: [
      {
        venue: { fullName: "Emirates Stadium" },
        status: { type: { name: "STATUS_FULL_TIME", state: "post", completed: true } },
        competitors: [
          {
            homeAway: "away",
            score: "1",
            team: {
              id: "349",
              abbreviation: "BOU",
              displayName: "AFC Bournemouth",
              logo: "https://a.espncdn.com/bou.png",
            },
          },
          {
            homeAway: "home",
            score: "2",
            team: { id: "359", abbreviation: "ARS", displayName: "Arsenal" },
          },
        ],
      },
    ],
    ...over,
  };
}

void test("a soccer final parses with sides from the flag, not the order", () => {
  const [e] = parseScheduleEvents({ events: [game()] }, league("epl"));
  assert.ok(e);
  assert.equal(e.status, "final");
  assert.equal(e.home.name, "Arsenal");
  assert.equal(e.away.name, "AFC Bournemouth");
  assert.equal(e.homeScore, 2);
  assert.equal(e.awayScore, 1);
  assert.equal(e.startsAt, Date.parse("2026-12-13T14:00Z") / 1000);
  assert.equal(e.seasonType, null);
  assert.equal(e.venue?.name, "Emirates Stadium");
});

void test("club and college teams are keyed by id, pro teams by abbreviation", () => {
  const [club] = parseScheduleEvents({ events: [game()] }, league("epl"));
  assert.equal(club.home.key, "epl:359");
  const [pro] = parseScheduleEvents({ events: [game()] }, league("nba"));
  assert.equal(pro.home.key, "nba:ARS");
});

void test("a scheduled game carries no score, and a placeholder side is skipped", () => {
  const scheduled = game({
    id: "1",
    competitions: [
      {
        status: { type: { name: "STATUS_SCHEDULED", state: "pre", completed: false } },
        competitors: [
          { homeAway: "home", score: "0", team: { id: "1", abbreviation: "A", displayName: "A" } },
          { homeAway: "away", score: "0", team: { id: "2", abbreviation: "B", displayName: "B" } },
        ],
      },
    ],
  });
  const placeholder = game({
    id: "2",
    competitions: [
      {
        status: { type: { name: "STATUS_SCHEDULED", state: "pre" } },
        competitors: [
          { homeAway: "home", team: { id: "-1", abbreviation: "TBD", displayName: "TBD" } },
          { homeAway: "away", team: { id: "2", abbreviation: "B", displayName: "B" } },
        ],
      },
    ],
  });
  const out = parseScheduleEvents({ events: [scheduled, placeholder, "junk"] }, league("nba"));
  assert.equal(out.length, 1);
  assert.equal(out[0]?.homeScore, undefined);
});

void test("statuses: names first, then only the safe states", () => {
  assert.equal(mapScheduleStatus("STATUS_FIRST_HALF", "in", false), "in_progress");
  assert.equal(mapScheduleStatus("STATUS_FINAL_PEN", "post", true), "final");
  assert.equal(mapScheduleStatus("STATUS_POSTPONED", "post", false), "postponed");
  assert.equal(mapScheduleStatus("STATUS_SUSPENDED", "in", false), "in_progress");
  assert.equal(mapScheduleStatus("STATUS_CANCELED", "post", false), "cancelled");
  assert.equal(mapScheduleStatus("STATUS_SOMETHING_NEW", "pre", false), "scheduled");
  assert.equal(mapScheduleStatus("STATUS_SOMETHING_NEW", "post", true), "final");
  // After the scheduled window but not completed: could be called off. Not guessed.
  assert.equal(mapScheduleStatus("STATUS_SOMETHING_NEW", "post", false), "unknown");
});

void test("a postseason stage is read from the season slug where the league has one", () => {
  const cup = game({ season: { year: 2026, type: 13830, slug: "mls-cup" } });
  assert.equal(parseScheduleEvents({ events: [cup] }, league("mls"))[0]?.seasonType, "postseason");
  const us = game({ season: { year: 2027, type: 1, slug: "preseason" } });
  assert.equal(parseScheduleEvents({ events: [us] }, league("mlb"))[0]?.seasonType, "preseason");
});

void test("a day calendar and a section calendar both parse", () => {
  assert.deepEqual(parseCalendar(["2026-10-04T07:00Z", "2026-10-03T07:00Z", 7]), {
    kind: "days",
    days: [Date.parse("2026-10-03T07:00Z"), Date.parse("2026-10-04T07:00Z")],
  });
  const cal = parseCalendar([
    {
      label: "Postseason",
      value: "3",
      startDate: "2026-12-13T08:00Z",
      endDate: "2027-01-28T07:59Z",
      entries: [
        {
          label: "Bowls",
          detail: "Dec 13-Jan 27",
          value: "1",
          startDate: "2026-12-13T08:00Z",
          endDate: "2027-01-28T07:59Z",
        },
        { label: "broken" },
      ],
    },
  ]);
  assert.ok(cal.kind === "sections");
  assert.equal(cal.sections[0]?.phase, "postseason");
  assert.equal(cal.sections[0]?.entries.length, 1);
  assert.deepEqual(parseCalendar(undefined), { kind: "none" });
});

void test("a calendar that lists the days WITHOUT games becomes the days with them (MLB)", () => {
  // As the feed sends it for baseball: the All-Star break, flagged not a whitelist.
  const range = {
    isWhitelist: false,
    startsAt: "2026-07-10T07:00Z",
    endsAt: "2026-07-18T06:59Z",
  };
  const cal = parseCalendar(["2026-07-13T07:00Z", "2026-07-15T07:00Z"], range);
  assert.equal(cal.kind, "days");
  assert.deepEqual(
    cal.days.map((d) => new Date(d).toISOString()),
    ["10", "11", "12", "14", "16", "17"].map((d) => `2026-07-${d}T07:00:00.000Z`),
  );
  // The same list flagged as a whitelist, or not flagged, is taken as game days.
  for (const isWhitelist of [true, undefined]) {
    const plain = parseCalendar(["2026-07-13T07:00Z", "2026-07-15T07:00Z"], {
      ...range,
      isWhitelist,
    });
    assert.equal(plain.kind === "days" ? plain.days.length : -1, 2);
  }
  // Without the range it is cut from, there is nothing to offer.
  assert.deepEqual(parseCalendar(["2026-07-13T07:00Z"], { isWhitelist: false }), { kind: "none" });
});

void test("days are stamped at Pacific midnight across the clock change, and the count is bounded", () => {
  const march = daysExcept(Date.parse("2026-03-06T08:00Z"), Date.parse("2026-03-10T06:59Z"), []);
  assert.deepEqual(
    march.map((d) => new Date(d).toISOString().slice(5, 16)),
    ["03-06T08:00", "03-07T08:00", "03-08T08:00", "03-09T07:00"],
  );
  assert.equal(
    daysExcept(Date.parse("2020-01-01T08:00Z"), Date.parse("2030-01-01T00:00Z"), []).length,
    400,
  );
});

void test("season facts: numbered phases for US leagues, stage names for soccer", () => {
  const nba = parseSeasonFacts(
    {
      leagues: [
        {
          season: {
            year: 2027,
            startDate: "2026-09-30T07:00Z",
            endDate: "2027-06-26T06:59Z",
            displayName: "2026-27",
            type: { type: 2, name: "Regular Season" },
          },
          calendar: ["2026-10-03T07:00Z"],
        },
      ],
    },
    league("nba"),
    5,
  );
  assert.equal(nba?.phase, "regular");
  assert.equal(nba.seasonLabel, "2026-27");
  assert.equal(nba.fetchedAt, 5);
  const mls = parseSeasonFacts(
    {
      leagues: [
        {
          season: {
            year: 2026,
            type: { id: "13830", name: "Western Conference Playoffs - Final" },
          },
        },
      ],
    },
    league("mls"),
    5,
  );
  assert.equal(mls?.phase, "postseason");
  assert.equal(mls.seasonLabel, "2026");
  const epl = parseSeasonFacts(
    { leagues: [{ season: { year: 2026, type: { name: "2026-27 English Premier League" } } }] },
    league("epl"),
    5,
  );
  assert.equal(epl?.phase, "regular");
  assert.equal(parseSeasonFacts({ leagues: [] }, league("epl"), 5), null);
});

void test("the scoreboard path carries the league's parameters in a fixed order", () => {
  assert.equal(
    scoreboardPath(league("ncaam"), { dates: "20261213" }),
    "/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=20261213&groups=50&limit=1000",
  );
  assert.equal(
    scoreboardPath(league("nba"), {}),
    "/apis/site/v2/sports/basketball/nba/scoreboard?limit=1000",
  );
  // College football's feed returns 25 games when asked for more than
  // about 500, so it asks for 400.
  assert.equal(
    scoreboardPath(league("ncaaf"), { seasontype: "2", week: "6" }),
    "/apis/site/v2/sports/football/college-football/scoreboard?groups=80&limit=400&seasontype=2&week=6",
  );
});

void test("a game the feed gives no time for is marked, and only while it is to be played", () => {
  const upcoming = (timeValid: unknown, name = "STATUS_SCHEDULED", state = "pre") => {
    const g = game({ date: "2027-02-20T05:00Z" });
    const [c] = g["competitions"] as Record<string, unknown>[];
    return {
      ...g,
      competitions: [
        { ...c, timeValid, status: { type: { name, state, completed: state === "post" } } },
      ],
    };
  };
  const parse = (g: Record<string, unknown>) =>
    parseScheduleEvents({ events: [g] }, league("mlb"))[0];
  assert.equal(parse(upcoming(false)).timeTbd, true);
  assert.equal(parse(upcoming(false)).startsAt, Date.parse("2027-02-20T05:00Z") / 1000);
  assert.equal(parse(upcoming(true)).timeTbd, undefined);
  assert.equal(parse(upcoming(undefined)).timeTbd, undefined);
  assert.equal(parse(upcoming(false, "STATUS_FINAL", "post")).timeTbd, undefined);
});

void test("a college side's ranking is read when it is 1 to 25, and never for another league", () => {
  const ranked = (home: unknown, away: unknown) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    const competitors = c["competitors"] as Record<string, unknown>[];
    return {
      ...g,
      competitions: [
        {
          ...c,
          competitors: competitors.map((t) => ({
            ...t,
            curatedRank: { current: t["homeAway"] === "home" ? home : away },
          })),
        },
      ],
    };
  };
  const parse = (g: Record<string, unknown>, id = "ncaam") =>
    parseScheduleEvents({ events: [g] }, league(id))[0];
  const both = parse(ranked(4, 25));
  assert.equal(both.homeRank, 4);
  assert.equal(both.awayRank, 25);
  // The feed gives an unranked side 99.
  const one = parse(ranked(99, 1));
  assert.equal("homeRank" in one, false);
  assert.equal(one.awayRank, 1);
  for (const bad of [0, 26, 3.5, "4", null, undefined]) {
    assert.equal("homeRank" in parse(ranked(bad, 99)), false, String(bad));
  }
  assert.equal("homeRank" in parse(game()), false);
  assert.equal("homeRank" in parse(ranked(4, 5), "nba"), false);
  assert.equal(parse(ranked(4, 5), "ncaaf").awayRank, 5);
});

void test("a game's event name is its first event note, trimmed and capped", () => {
  const noted = (notes: unknown) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    return { ...g, competitions: [{ ...c, notes }] };
  };
  const parse = (g: Record<string, unknown>) =>
    parseScheduleEvents({ events: [g] }, league("ncaaf"))[0];
  assert.equal(
    parse(noted([{ type: "event", headline: "  Rose Bowl   Game " }])).note,
    "Rose Bowl Game",
  );
  // Another kind of note is not the event's name.
  assert.equal(
    parse(
      noted([
        { type: "rotation", headline: "301" },
        { type: "event", headline: "World Series - Game 5" },
      ]),
    ).note,
    "World Series - Game 5",
  );
  assert.equal(parse(noted([{ type: "event", headline: "x".repeat(300) }])).note?.length, 96);
  for (const none of [
    undefined,
    [],
    [{ type: "event", headline: "" }],
    [{ headline: "No type" }],
    "x",
  ]) {
    assert.equal("note" in parse(noted(none)), false);
  }
});

void test("a game's networks are its national ones, in order, at most three", () => {
  const shown = (broadcasts: unknown) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    return parseScheduleEvents(
      { events: [{ ...g, competitions: [{ ...c, broadcasts }] }] },
      league("nhl"),
    )[0];
  };
  assert.equal(
    shown([
      { market: "home", names: ["MSGSN"] },
      { market: "national", names: ["ABC", " ESPN "] },
      { market: "away", names: ["NESN"] },
    ]).broadcast,
    "ABC, ESPN",
  );
  assert.equal(
    shown([
      { market: "national", names: ["A", "B"] },
      { market: "national", names: ["B", "C", "D"] },
    ]).broadcast,
    "A, B, C",
  );
  for (const none of [
    undefined,
    [],
    [{ market: "home", names: ["MSGSN"] }],
    [{ market: "national", names: [] }],
    [{ market: "national" }],
    "x",
  ]) {
    assert.equal("broadcast" in shown(none), false);
  }
});

void test("a game being played says where it stands, and no other game does", () => {
  const stands = (type: Record<string, unknown>) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    return parseScheduleEvents(
      { events: [{ ...g, competitions: [{ ...c, status: { type } }] }] },
      league("nhl"),
    )[0];
  };
  const live = { name: "STATUS_IN_PROGRESS", state: "in", completed: false };
  assert.equal(stands({ ...live, shortDetail: "  End of  2nd " }).liveDetail, "End of 2nd");
  assert.equal(stands({ ...live, shortDetail: "x".repeat(60) }).liveDetail?.length, 32);
  for (const none of [
    live,
    { ...live, shortDetail: " " },
    { ...live, shortDetail: 7 },
    {
      name: "STATUS_SCHEDULED",
      state: "pre",
      completed: false,
      shortDetail: "12/14 - 7:00 PM EST",
    },
    { name: "STATUS_FINAL", state: "post", completed: true, shortDetail: "Final/OT" },
  ]) {
    assert.equal("liveDetail" in stands(none), false);
  }
});

void test("a finished game keeps how it ended only when past regular time", () => {
  const ended = (type: Record<string, unknown>) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    return parseScheduleEvents(
      { events: [{ ...g, competitions: [{ ...c, status: { type } }] }] },
      league("nhl"),
    )[0];
  };
  const fin = { name: "STATUS_FINAL", state: "post", completed: true };
  assert.equal(ended({ ...fin, shortDetail: "Final/SO" }).finalDetail, "Final/SO");
  assert.equal(ended({ ...fin, shortDetail: " Final/2OT " }).finalDetail, "Final/2OT");
  for (const none of [
    fin,
    { ...fin, shortDetail: "Final" },
    { ...fin, shortDetail: "FT" },
    { name: "STATUS_IN_PROGRESS", state: "in", completed: false, shortDetail: "Final/OT" },
  ]) {
    assert.equal("finalDetail" in ended(none), false);
  }
  assert.equal(parseFinalDetail("x".repeat(40)).length, 16);
});

void test("the feed's real endings are kept, and its plain finals are not", () => {
  for (const kept of ["Final/OT", "Final/SO", "FT-Pens", "Final/11"]) {
    assert.equal(parseFinalDetail(kept), kept);
  }
  for (const plain of ["Final", "FT"]) assert.equal(parseFinalDetail(plain), "");
});

void test("a finished game settled on penalties keeps both shootout scores", () => {
  const settled = (home: unknown, away: unknown, type: Record<string, unknown>) => {
    const g = game();
    const [c] = g["competitions"] as Record<string, unknown>[];
    const competitors = (c["competitors"] as Record<string, unknown>[]).map((x) => ({
      ...x,
      shootoutScore: x["homeAway"] === "home" ? home : away,
    }));
    return parseScheduleEvents(
      { events: [{ ...g, competitions: [{ ...c, competitors, status: { type } }] }] },
      league("epl"),
    )[0];
  };
  const pens = { name: "STATUS_FINAL_PEN", state: "post", completed: true, shortDetail: "FT-Pens" };
  const e = settled(4, 3, pens);
  assert.equal(e.homeShootout, 4);
  assert.equal(e.awayShootout, 3);
  // Both or neither, whole numbers only, and only once the game is over.
  for (const [h, a, type] of [
    [4, undefined, pens],
    [4, -1, pens],
    [4.5, 3, pens],
    [4, 3, { name: "STATUS_IN_PROGRESS", state: "in", completed: false }],
  ] as const) {
    const none = settled(h, a, type);
    assert.equal("homeShootout" in none, false);
  }
  assert.equal(shootoutScore("6"), 6);
  assert.equal(shootoutScore(100), undefined);
});

const withOdds = (odds: unknown[], scheduled: boolean): Record<string, unknown> => {
  const base = (game()["competitions"] as Record<string, unknown>[])[0];
  return game({
    competitions: [
      {
        ...base,
        ...(scheduled
          ? { status: { type: { name: "STATUS_SCHEDULED", state: "pre", completed: false } } }
          : {}),
        odds,
      },
    ],
  });
};
const TWO_WAY = [
  {
    provider: { name: "DraftKings" },
    moneyline: { home: { close: { odds: "-288" } }, away: { close: { odds: "+235" } } },
  },
];

void test("a game to be played carries the sportsbook line, a finished one does not", () => {
  const upcoming = parseScheduleEvents({ events: [withOdds(TWO_WAY, true)] }, league("nba"));
  assert.equal(upcoming[0]?.status, "scheduled");
  assert.deepEqual(upcoming[0]?.line, { homeBps: 7132, book: "DraftKings" });
  const over = parseScheduleEvents({ events: [withOdds(TWO_WAY, false)] }, league("nba"));
  assert.equal(over[0]?.status, "final");
  assert.equal(over[0]?.line, undefined);
});

void test("a soccer game needs a draw price to carry a line", () => {
  const parsed = parseScheduleEvents({ events: [withOdds(TWO_WAY, true)] }, league("epl"));
  assert.equal(parsed[0]?.status, "scheduled");
  assert.equal(parsed[0]?.line, undefined);
});

test("review F-6: a soccer ending comes from the status name and shootout, never only the detail", () => {
  // AET / PEN by name, even when the short detail is missing or plain.
  assert.equal(finalEnding("STATUS_FINAL_AET", "", false, true), "AET");
  assert.equal(finalEnding("STATUS_FINAL_PEN", "FT", false, true), "PEN");
  // A detail that says more than "Final" is kept as the feed wrote it.
  assert.equal(finalEnding("STATUS_FINAL_OVERTIME", "Final/2OT", false, false), "Final/2OT");
  // A shootout score alone says penalties.
  assert.equal(finalEnding("STATUS_FINAL", "", true, true), "PEN");
  // A plain regular-time final settles.
  assert.equal(finalEnding("STATUS_FULL_TIME", "FT", false, true), "");
  assert.equal(finalEnding("STATUS_FINAL", "", false, true), "");
  // An unknown final name with no detail waits in soccer…
  assert.equal(finalEnding("STATUS_SOMETHING_NEW", "", false, true), "unconfirmed");
  // …but not in sports where the final score is the result.
  assert.equal(finalEnding("STATUS_SOMETHING_NEW", "", false, false), "");
});
