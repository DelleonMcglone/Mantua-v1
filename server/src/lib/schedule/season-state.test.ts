import assert from "node:assert/strict";
import { test } from "node:test";

import { deriveSeasonState, FACTS_STALE_MS, type SeasonFacts } from "./season-state.ts";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-14T02:00:00Z");
const at = (iso: string): number => Date.parse(iso);

function facts(over: Partial<SeasonFacts>): SeasonFacts {
  return {
    seasonLabel: "2026",
    seasonYear: 2026,
    startsAt: at("2026-09-30T07:00Z"),
    endsAt: at("2027-06-26T06:59Z"),
    phase: "regular",
    typeName: "Regular Season",
    calendar: { kind: "none" },
    fetchedAt: NOW - 3_600_000,
    ...over,
  };
}

const days = (...isos: string[]) => ({ kind: "days" as const, days: isos.map(at) });
const base = { now: NOW, nextGameAt: null, liveNow: false, breakDays: 4 };

void test("no facts, or facts days old, is data unavailable", () => {
  assert.equal(deriveSeasonState({ ...base, facts: null }).status, "DATA_UNAVAILABLE");
  assert.equal(
    deriveSeasonState({ ...base, facts: facts({ fetchedAt: NOW - 4 * DAY }) }).status,
    "DATA_UNAVAILABLE",
  );
});

void test("a league playing on its normal rhythm is active", () => {
  const f = facts({
    calendar: days("2026-10-20T07:00Z", "2026-12-13T08:00Z", "2026-12-14T08:00Z"),
  });
  const state = deriveSeasonState({ ...base, facts: f, nextGameAt: NOW + 3_600_000 });
  assert.equal(state.status, "ACTIVE");
  assert.equal(state.nextGameAt, NOW + 3_600_000);
});

void test("the calendar supplies the next game day when no game is stored", () => {
  const f = facts({ calendar: days("2026-10-20T07:00Z", "2026-12-15T08:00Z") });
  const state = deriveSeasonState({ ...base, facts: f });
  assert.equal(state.status, "ACTIVE");
  assert.equal(state.nextGameAt, at("2026-12-15T08:00Z"));
});

void test("a gap longer than the league's usual one is a season break", () => {
  const f = facts({ calendar: days("2026-10-20T07:00Z", "2027-01-19T08:00Z") });
  const input = { ...base, facts: f, nextGameAt: at("2027-01-19T20:00Z"), breakDays: 12 };
  assert.equal(deriveSeasonState(input).status, "SEASON_BREAK");
  // A game being played right now is never a break.
  assert.equal(deriveSeasonState({ ...input, liveNow: true }).status, "ACTIVE");
});

void test("preseason and postseason come from the feed's phase", () => {
  const cal = days("2026-10-03T07:00Z", "2026-12-15T08:00Z");
  assert.equal(
    deriveSeasonState({ ...base, facts: facts({ phase: "preseason", calendar: cal }) }).status,
    "PRESEASON",
  );
  // MLS on 2026-12-13: the final is five days out and it is still the postseason.
  assert.equal(
    deriveSeasonState({
      ...base,
      breakDays: 3,
      facts: facts({
        phase: "postseason",
        calendar: days("2026-02-21T08:00Z", "2026-12-18T08:00Z"),
      }),
    }).status,
    "POSTSEASON",
  );
});

void test("a typed section calendar decides the phase by the clock", () => {
  const f = facts({
    phase: "regular",
    startsAt: at("2026-02-01T08:00Z"),
    endsAt: at("2027-01-28T07:59Z"),
    calendar: {
      kind: "sections",
      sections: [
        {
          label: "Regular Season",
          phase: "regular",
          value: "2",
          startsAt: at("2026-08-22T07:00Z"),
          endsAt: at("2026-12-13T07:59Z"),
          entries: [],
        },
        {
          label: "Postseason",
          phase: "postseason",
          value: "3",
          startsAt: at("2026-12-13T08:00Z"),
          endsAt: at("2027-01-28T07:59Z"),
          entries: [],
        },
        {
          label: "Off Season",
          phase: "offseason",
          value: "4",
          startsAt: at("2027-01-28T08:00Z"),
          endsAt: at("2027-02-01T07:59Z"),
          entries: [],
        },
      ],
    },
  });
  const next = at("2026-12-15T22:30Z");
  assert.equal(deriveSeasonState({ ...base, facts: f, nextGameAt: next }).status, "POSTSEASON");
  assert.equal(
    deriveSeasonState({
      ...base,
      facts: { ...f, fetchedAt: at("2027-01-29T11:00Z") },
      now: at("2027-01-29T12:00Z"),
    }).status,
    "OFFSEASON",
  );
});

void test("a season whose window closed, or whose calendar ran out, is the offseason", () => {
  // MLB on 2026-12-13: the feed's season ended in November.
  const mlb = facts({
    endsAt: at("2026-11-12T07:59Z"),
    calendar: days("2026-02-19T08:00Z", "2026-11-01T07:00Z"),
  });
  assert.equal(deriveSeasonState({ ...base, facts: mlb }).status, "OFFSEASON");
  // MLS the day after its final: the window is open to Dec 31 but nothing is left.
  const mls = facts({
    endsAt: at("2026-12-31T04:59Z"),
    phase: "postseason",
    calendar: days("2026-02-21T08:00Z", "2026-12-18T08:00Z"),
  });
  assert.equal(
    deriveSeasonState({
      ...base,
      facts: { ...mls, fetchedAt: at("2026-12-20T11:00Z") },
      now: at("2026-12-20T12:00Z"),
    }).status,
    "OFFSEASON",
  );
});

void test("a new season that has not played its first game is the offseason, with the opener", () => {
  // A soccer season "starts" on June 1 in the feed; its first game is in August.
  const f = facts({
    startsAt: at("2027-06-01T04:00Z"),
    endsAt: at("2028-06-01T03:59Z"),
    calendar: days("2027-08-20T07:00Z", "2027-08-21T07:00Z"),
  });
  const now = at("2027-07-01T00:00Z");
  const state = deriveSeasonState({ ...base, facts: { ...f, fetchedAt: now }, now });
  assert.equal(state.status, "OFFSEASON");
  assert.equal(state.nextGameAt, at("2027-08-20T07:00Z"));
});

void test("a season with no game listed anywhere is schedule pending", () => {
  // WNBA 2027 as the feed had it on 2026-12-13: a window, no calendar, no games.
  const f = facts({ startsAt: at("2027-04-12T07:00Z"), endsAt: at("2027-12-01T07:59Z") });
  assert.equal(deriveSeasonState({ ...base, facts: f }).status, "SCHEDULE_PENDING");
});

// P1: transitions at the edges.
void test("a season rolls over by itself: off season, then the new season's first day", () => {
  const day = (iso: string): number => Date.parse(iso);
  const old: SeasonFacts = {
    seasonLabel: "2026",
    seasonYear: 2026,
    startsAt: day("2026-02-19T08:00Z"),
    endsAt: day("2026-11-12T07:59Z"),
    phase: "regular",
    typeName: "Regular Season",
    calendar: { kind: "days", days: [day("2026-11-01T07:00Z")] },
    fetchedAt: day("2026-12-14T10:15Z"),
  };
  const offNow = day("2026-12-14T12:00Z");
  // Next year's exhibition games are already stored; the league is still off.
  assert.equal(
    deriveSeasonState({
      facts: old,
      now: offNow,
      nextGameAt: day("2027-02-19T18:05Z"),
      liveNow: false,
      breakDays: 4,
    }).status,
    "OFFSEASON",
  );
  // The feed starts describing the new season before it begins.
  const next: SeasonFacts = {
    ...old,
    seasonLabel: "2027",
    seasonYear: 2027,
    startsAt: day("2027-02-18T08:00Z"),
    endsAt: day("2027-11-10T07:59Z"),
    phase: "preseason",
    typeName: "Spring Training",
    calendar: { kind: "days", days: [day("2027-02-19T08:00Z"), day("2027-03-24T07:00Z")] },
    fetchedAt: day("2027-02-10T10:15Z"),
  };
  const input = { facts: next, nextGameAt: day("2027-02-19T18:05Z"), liveNow: false, breakDays: 4 };
  assert.equal(deriveSeasonState({ ...input, now: day("2027-02-10T12:00Z") }).status, "OFFSEASON");
  assert.equal(
    deriveSeasonState({
      ...input,
      facts: { ...next, fetchedAt: day("2027-02-19T10:15Z") },
      now: day("2027-02-19T17:00Z"),
    }).status,
    "PRESEASON",
  );
});

void test("a game being played outranks every calendar reading", () => {
  const day = (iso: string): number => Date.parse(iso);
  const facts: SeasonFacts = {
    seasonLabel: "2026-27",
    seasonYear: 2027,
    startsAt: day("2026-10-01T08:00Z"),
    // The feed's window closed yesterday, but a game is on.
    endsAt: day("2026-12-13T07:59Z"),
    phase: "regular",
    typeName: "Regular Season",
    calendar: { kind: "days", days: [day("2026-12-12T08:00Z")] },
    fetchedAt: day("2026-12-14T01:00Z"),
  };
  const state = deriveSeasonState({
    facts,
    now: day("2026-12-14T02:00Z"),
    nextGameAt: null,
    liveNow: true,
    breakDays: 4,
  });
  assert.equal(state.status, "ACTIVE");
});

void test("facts exactly at the stale limit still count; one minute past do not", () => {
  const day = (iso: string): number => Date.parse(iso);
  const facts: SeasonFacts = {
    seasonLabel: "2026-27",
    seasonYear: 2027,
    startsAt: day("2026-10-01T08:00Z"),
    endsAt: day("2027-06-30T07:59Z"),
    phase: "regular",
    typeName: "Regular Season",
    calendar: { kind: "days", days: [day("2026-12-10T08:00Z"), day("2026-12-18T08:00Z")] },
    fetchedAt: day("2026-12-11T10:15Z"),
  };
  const base = { facts, nextGameAt: day("2026-12-18T23:00Z"), liveNow: false, breakDays: 4 };
  const limit = facts.fetchedAt + FACTS_STALE_MS;
  assert.equal(deriveSeasonState({ ...base, now: limit }).status, "SEASON_BREAK");
  assert.equal(deriveSeasonState({ ...base, now: limit + 60_000 }).status, "DATA_UNAVAILABLE");
});
