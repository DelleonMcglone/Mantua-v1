import assert from "node:assert/strict";
import { test } from "node:test";

import { openingLine, showsSchedule, statusLabel } from "./league-info.ts";
import {
  buildPeriods,
  dayPeriods,
  defaultPeriod,
  homeLabel,
  loadedPeriods,
  matchdayPeriods,
  periodAt,
  periodDates,
  rollingWeeks,
  sectionPeriods,
  pastPeriods,
} from "./periods.ts";

const at = (iso: string): number => Date.parse(iso);
const DAY = 86_400_000;

void test("a daily league gets one step per game day, named on the feed's clock", () => {
  const periods = dayPeriods([at("2026-12-14T08:00Z"), at("2026-12-13T08:00Z")], "en-US");
  assert.deepEqual(
    periods.map((p) => p.label),
    ["Sun, Dec 13", "Mon, Dec 14"],
  );
  assert.equal(periods[0].endExclusive - periods[0].start, DAY);
});

void test("soccer game days on consecutive dates are one matchday", () => {
  const days = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-26", "2027-01-02"].map((d) =>
    at(`${d}T08:00Z`),
  );
  const periods = matchdayPeriods(days, 4, "en-US");
  assert.deepEqual(
    periods.map((p) => p.label),
    ["Dec 19 – Dec 21", "Sat, Dec 26", "Sat, Jan 2"],
  );
  assert.equal(periods[0].endExclusive, at("2026-12-22T08:00Z"));
});

void test("a long run of daily fixtures still splits", () => {
  const days = [26, 27, 28, 29, 30].map((d) => at(`2026-12-${String(d)}T08:00Z`));
  assert.deepEqual(
    matchdayPeriods(days, 4, "en-US").map((p) => p.label),
    ["Dec 26 – Dec 29", "Wed, Dec 30"],
  );
});

void test("weeks come straight from the calendar; the feed's off season is left out", () => {
  const periods = sectionPeriods(
    {
      kind: "sections",
      sections: [
        {
          label: "Regular Season",
          phase: "regular",
          startsAt: at("2026-08-22T07:00Z"),
          endsAt: at("2026-09-14T06:59Z"),
          entries: [
            { label: "Week 1", startsAt: at("2026-08-22T07:00Z"), endsAt: at("2026-09-08T06:59Z") },
            { label: "Week 2", startsAt: at("2026-09-08T07:00Z"), endsAt: at("2026-09-14T06:59Z") },
          ],
        },
        {
          label: "Off Season",
          phase: "offseason",
          startsAt: at("2027-01-28T08:00Z"),
          endsAt: at("2027-02-01T07:59Z"),
          entries: [
            {
              label: "All-Star",
              startsAt: at("2027-01-28T08:00Z"),
              endsAt: at("2027-01-31T08:00Z"),
            },
          ],
        },
      ],
    },
    "en-US",
  );
  assert.deepEqual(
    periods.map((p) => p.label),
    ["Week 1", "Week 2"],
  );
});

void test("a round longer than four weeks is split by month", () => {
  const periods = sectionPeriods(
    {
      kind: "sections",
      sections: [
        {
          label: "UEFA Champions League",
          phase: null,
          startsAt: at("2026-07-01T04:00Z"),
          endsAt: at("2027-07-01T03:59Z"),
          entries: [
            {
              label: "League Phase",
              startsAt: at("2026-11-20T08:00Z"),
              endsAt: at("2027-02-15T07:59Z"),
            },
            {
              label: "Rd of 16",
              startsAt: at("2027-03-08T08:00Z"),
              endsAt: at("2027-04-05T06:59Z"),
            },
          ],
        },
      ],
    },
    "en-US",
  );
  assert.deepEqual(
    periods.map((p) => p.label),
    [
      "League Phase, November",
      "League Phase, December",
      "League Phase, January",
      "League Phase, February",
      "Rd of 16",
    ],
  );
  for (const p of periods) assert.ok(p.endExclusive - p.start <= 31 * DAY);
  // The pieces meet with no gap and no overlap.
  assert.equal(periods[1].start, periods[0].endExclusive);
  assert.equal(periods[2].start, at("2027-01-01T05:00Z"));
});

void test("with no calendar the page falls back to rolling weeks", () => {
  const now = at("2026-12-16T15:00:00Z");
  const periods = buildPeriods({ sportId: "basketball", calendar: { kind: "none" } }, now);
  assert.equal(periods.length, 5);
  assert.equal(periods[1].label, "This week");
  assert.ok(periods[1].start <= now && now < periods[1].endExclusive);
  assert.equal(rollingWeeks(now).length, 5);
});

void test("soccer calendars become matchdays, other day calendars stay days", () => {
  const days = [at("2026-12-19T08:00Z"), at("2026-12-20T08:00Z")];
  assert.equal(buildPeriods({ sportId: "soccer", calendar: { kind: "days", days } }, 0).length, 1);
  assert.equal(buildPeriods({ sportId: "hockey", calendar: { kind: "days", days } }, 0).length, 2);
});

void test("the page opens on today's step, else the next one, else the last", () => {
  const periods = dayPeriods(
    [at("2026-12-12T08:00Z"), at("2026-12-14T08:00Z"), at("2026-12-16T08:00Z")],
    "en-US",
  );
  const active = { seasonStatus: "ACTIVE" as const, nextGameAt: null };
  assert.equal(defaultPeriod(periods, active, at("2026-12-14T20:00Z"))?.label, "Mon, Dec 14");
  assert.equal(defaultPeriod(periods, active, at("2026-12-15T20:00Z"))?.label, "Wed, Dec 16");
  assert.equal(defaultPeriod(periods, active, at("2026-12-30T20:00Z"))?.label, "Wed, Dec 16");
  assert.equal(defaultPeriod([], active, 0), null);
});

void test("on a season break the page opens where play resumes", () => {
  const periods = [
    {
      key: "a",
      label: "League Phase, December",
      start: at("2026-12-01T05:00Z"),
      endExclusive: at("2027-01-01T05:00Z"),
    },
    {
      key: "b",
      label: "League Phase, January",
      start: at("2027-01-01T05:00Z"),
      endExclusive: at("2027-02-01T05:00Z"),
    },
  ];
  const info = { seasonStatus: "SEASON_BREAK" as const, nextGameAt: "2027-01-19T17:45:00.000Z" };
  assert.equal(defaultPeriod(periods, info, at("2026-12-14T02:00Z"))?.key, "b");
});

void test("a period's dates are the UTC days that cover it", () => {
  const [p] = dayPeriods([at("2026-12-13T08:00Z")]);
  assert.equal(periodDates(p), "20261213-20261214");
});

void test("season states read in plain words, and only playing states show a schedule", () => {
  assert.equal(statusLabel("SEASON_BREAK"), "Season break");
  assert.equal(statusLabel("OFFSEASON"), "Offseason");
  assert.equal(showsSchedule("POSTSEASON"), true);
  assert.equal(showsSchedule("OFFSEASON"), false);
  assert.equal(showsSchedule("DATA_UNAVAILABLE"), false);
});

void test("an opening date is never called confirmed unless it is", () => {
  const date = "2027-03-25T00:10:00.000Z";
  assert.equal(
    openingLine({ nextSeasonStartDate: null, dateConfirmed: false }),
    "Opening date not announced yet.",
  );
  assert.match(
    openingLine({ nextSeasonStartDate: date, dateConfirmed: false }, "en-US"),
    /^Expected to open .*2027\. Date not confirmed\.$/,
  );
  assert.match(
    openingLine({ nextSeasonStartDate: date, dateConfirmed: true }, "en-US"),
    /^Opens .*2027\.$/,
  );
});

void test("only the steps the stored games cover are offered", () => {
  const days = [1, 2, 3, 4, 5].map((d) => at(`2026-12-0${String(d)}T08:00Z`));
  const info = {
    sportId: "hockey",
    calendar: { kind: "days" as const, days },
    gamesFrom: "2026-12-03T00:00:00.000Z",
    gamesTo: "2026-12-05T03:00:00.000Z",
  };
  assert.deepEqual(
    buildPeriods(info, 0, "en-US").map((p) => p.label),
    ["Wed, Dec 2", "Thu, Dec 3", "Fri, Dec 4"],
  );
  const all = dayPeriods(days, "en-US");
  assert.equal(loadedPeriods(all, {}).length, 5);
  // A range that matches nothing keeps every step instead of leaving none.
  assert.equal(
    loadedPeriods(all, { gamesFrom: "2028-01-01T00:00:00Z", gamesTo: "2028-01-02T00:00:00Z" })
      .length,
    5,
  );
});

void test("between seasons, last season's steps come from its stored game days", () => {
  const day = (iso: string) => Date.parse(iso);
  const now = day("2026-12-14T03:00:00Z");
  const info = {
    sportId: "basketball",
    pastGameDays: [day("2026-10-20T07:00Z"), day("2026-08-18T07:00Z"), day("2026-09-19T07:00Z")],
  };
  assert.deepEqual(
    pastPeriods(info, now, "en-US").map((p) => p.label),
    ["Tue, Aug 18", "Sat, Sep 19", "Tue, Oct 20"],
  );
  // A day still to come is not the past.
  assert.equal(
    pastPeriods({ ...info, pastGameDays: [...info.pastGameDays, day("2027-02-19T08:00Z")] }, now)
      .length,
    3,
  );
  // Nothing stored: nothing to offer.
  assert.deepEqual(pastPeriods({ sportId: "basketball" }, now), []);
  assert.deepEqual(pastPeriods({ sportId: "basketball", pastGameDays: [] }, now), []);
  // Soccer steps by matchday: back-to-back days are one step.
  const soccer = pastPeriods(
    {
      sportId: "soccer",
      pastGameDays: [day("2026-10-17T04:00Z"), day("2026-10-18T04:00Z"), day("2026-10-24T04:00Z")],
    },
    now,
  );
  assert.equal(soccer.length, 2);
});

test("a moment finds the step it falls in, and none outside the steps", () => {
  const day = 86_400_000;
  const periods = dayPeriods([10 * day, 12 * day], "en-US");
  assert.equal(periodAt(periods, 10 * day)?.start, 10 * day);
  assert.equal(periodAt(periods, 13 * day - 1)?.start, 12 * day);
  assert.equal(periodAt(periods, 11 * day), null);
  assert.equal(periodAt(periods, 13 * day), null);
  assert.equal(periodAt([], 10 * day), null);
});

void test("the way back to the opening step is named for what that step is", () => {
  const step = {
    key: "a",
    label: "x",
    start: at("2026-12-14T05:00Z"),
    endExclusive: at("2026-12-15T05:00Z"),
  };
  const during = at("2026-12-14T20:00Z");
  assert.equal(homeLabel("day", step, during), "Today");
  assert.equal(homeLabel("week", step, during), "This week");
  assert.equal(homeLabel("matchday", step, during), "Current matchday");
  assert.equal(homeLabel("round", step, during), "Current round");
  // A league on a break, or a day with no games, opens on what comes next.
  assert.equal(homeLabel("day", step, at("2026-12-13T20:00Z")), "Next games");
  // After the last stored step.
  assert.equal(homeLabel("day", step, at("2026-12-16T20:00Z")), "Latest games");
});
