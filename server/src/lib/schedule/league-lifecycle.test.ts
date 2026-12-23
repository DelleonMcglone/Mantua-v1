import assert from "node:assert/strict";
import { test } from "node:test";
import { lifecycleOf } from "../sports/event-lifecycle.ts";
import { anyInPlay, freshMsFor, CANONICAL_FRESH_MS } from "../sports/feed-freshness.ts";
import { parseScheduleEvents } from "./espn-schedule.ts";
import { LEAGUE_REGISTRY } from "./registry.ts";
import { deriveSeasonState, FACTS_STALE_MS, type SeasonFacts } from "./season-state.ts";
import { canonicalToPublicSlate } from "../sports/public-slate.ts";
import { schedulePublicSlate, SCHEDULE_FRESH_LIVE_MS } from "./slate-read.ts";
import { planScheduleResolution } from "./market-resolution.ts";
import { parseEvent } from "../sports/espn.ts";
import { planResolution } from "../sports/resolution.ts";

// Synthetic scoreboards and pure planners only. No signer or external feed.
const date = "2026-09-14T17:00Z";
const now = Date.parse(date);
for (const league of LEAGUE_REGISTRY) {
  function raw(name: string, state: string, score = "0") {
    const competition = {
      status: { type: { name, state, completed: state === "post" } },
      competitors: ["home", "away"].map((homeAway, i) => ({
        homeAway,
        score: i === 0 ? score : "0",
        team: { id: String(i + 1), abbreviation: i ? "AWY" : "HME", displayName: homeAway },
      })),
    };
    return { id: "123", date, competitions: [competition] };
  }

  function read(name: string, state: string, score = "0") {
    const events = [raw(name, state, score)];
    const rows = parseScheduleEvents({ events }, league);
    assert.equal(rows.length, 1);
    const row = rows.at(0);
    assert.ok(row);
    return row;
  }

  test(`${league.leagueId} — empty slate and scheduled game without prices`, () => {
    assert.deepEqual(parseScheduleEvents({ events: [] }, league), []);
    const event = read("STATUS_SCHEDULED", "pre");
    assert.equal(event.status, "scheduled");
    assert.equal(event.line, undefined);
    assert.equal(event.bookLines, undefined);
  });

  test(`${league.leagueId} — suspension keeps the live freshness limit`, () => {
    const event = read("STATUS_SUSPENDED", "in", "1");
    assert.equal(event.status, "in_progress");
    const live = anyInPlay([{ status: event.status, startsAt: event.startsAt * 1000 }], now);
    const age = 20 * 60_000;
    assert.ok(age > freshMsFor(live));
    assert.ok(age < freshMsFor(anyInPlay([], now)));
  });

  test(`${league.leagueId} — corrected final requires review even in reverse arrival order`, () => {
    const name = league.sportId === "soccer" ? "STATUS_FULL_TIME" : "STATUS_FINAL";
    const revisions = ["1", "2"].map((score, i) => {
      const event = read(name, "post", score);
      assert.equal(event.status, "final");
      assert.equal(event.homeScore, i + 1);
      return {
        status: event.status,
        homeScore: event.homeScore ?? null,
        awayScore: event.awayScore ?? null,
        observedAt: new Date(now + i * 60_000),
      };
    });
    const result = lifecycleOf(revisions.reverse());
    assert.equal(result.needsReview, true);
    assert.match(result.steps.at(-1)?.reason ?? "", /1-0 → 2-0/);
  });
  const id = league.leagueId;
  test(`${id} — postponement, cancellation, interrupted play and resumption`, () => {
    function revision(name: string, state: string, step: number, score = "0") {
      const event =
        id === "nfl" ? parseEvent(raw(name, state, score), "nfl") : read(name, state, score);
      return {
        status: event.status,
        homeScore: event.homeScore ?? null,
        awayScore: event.awayScore ?? null,
        observedAt: new Date(now + step * 60000),
      };
    }
    const scheduled = revision("STATUS_SCHEDULED", "pre", 0);
    const postponed = revision("STATUS_POSTPONED", "pre", 1);
    const cancelled = revision("STATUS_CANCELED", "pre", 2);
    assert.equal(lifecycleOf([scheduled, postponed]).state, "postponed");
    assert.equal(lifecycleOf([scheduled, postponed, cancelled]).state, "cancelled");
    const playing = revision("STATUS_SUSPENDED", "in", 3, "1");
    assert.equal(lifecycleOf([cancelled, playing]).needsReview, true);
    // Historical adapters emitted postponed after kickoff for interrupted games.
    const interrupted = [scheduled, playing, revision("STATUS_POSTPONED", "pre", 4, "1")];
    assert.equal(lifecycleOf(interrupted).state, "suspended");
    const resumed = revision("STATUS_IN_PROGRESS", "in", 5, "1");
    assert.equal(lifecycleOf([...interrupted, resumed]).state, "in_progress");
  });

  const day = 86_400_000;

  test(`${id} — season states, league-specific break boundary and stale calendar`, () => {
    const facts: SeasonFacts = {
      seasonLabel: "2026",
      seasonYear: 2026,
      startsAt: now - day,
      endsAt: now + 120 * day,
      phase: "regular",
      typeName: null,
      calendar: { kind: "none" },
      fetchedAt: now,
    };
    const gap = now + league.breakDays * day;
    const state = (over: Partial<SeasonFacts>, nextGameAt: number | null = gap, liveNow = false) =>
      deriveSeasonState({
        facts: { ...facts, ...over },
        now,
        breakDays: league.breakDays,
        nextGameAt,
        liveNow,
      }).status;
    assert.equal(state({ phase: "offseason" }, null), "OFFSEASON");
    assert.equal(state({ endsAt: now - 1 }), "OFFSEASON");
    assert.equal(state({}, null), "SCHEDULE_PENDING");
    assert.equal(state({ phase: "preseason" }), "PRESEASON");
    assert.equal(state({ phase: "postseason" }), "POSTSEASON");
    assert.equal(state({}), "ACTIVE");
    assert.equal(state({}, gap + 1), "SEASON_BREAK");
    assert.equal(state({}, gap + 1, true), "ACTIVE");
    assert.equal(state({ fetchedAt: now - FACTS_STALE_MS }), "ACTIVE");
    assert.equal(state({ fetchedAt: now - FACTS_STALE_MS - 1 }), "DATA_UNAVAILABLE");
  });

  test(`${id} — public slate exposes the exact freshness boundary without inventing odds`, () => {
    const row = {
      providerEventId: "123",
      startsAt: new Date(now - 1000),
      status: "in_progress",
      homeTeam: "Home",
      awayTeam: "Away",
      homeTeamKey: id + ":H",
      awayTeamKey: id + ":A",
      homeScore: 1,
      awayScore: 0,
      lastPolledAt: null,
      homeOpeningProbability: null,
      homeAbbreviation: "H",
      awayAbbreviation: "A",
    };
    const render = (dataAsOf: number | null) => {
      const slate = { events: [row], dataAsOf };
      return id === "nfl"
        ? canonicalToPublicSlate(id, slate, { now })
        : schedulePublicSlate(id, slate, now);
    };
    const limit = id === "nfl" ? CANONICAL_FRESH_MS : SCHEDULE_FRESH_LIVE_MS;
    assert.equal(render(now - limit).delayed, false);
    const stale = render(now - limit - 1);
    assert.equal(stale.delayed, true);
    assert.equal(stale.dataAsOf, now - limit - 1);
    assert.equal(stale.events[0].liveOdds, undefined);
    assert.equal(stale.events[0].homeWinProbabilityBps, undefined);
    assert.equal(render(null).delayed, true);
  });

  test(`${id} — suspended games wait, delayed finals hold and conflicting corrections cannot resolve`, () => {
    const nowSeconds = now / 1000 + 3600;
    const finalName = league.sportId === "soccer" ? "STATUS_FULL_TIME" : "STATUS_FINAL";
    if (id === "nfl") {
      const event = parseEvent(raw(finalName, "post", "2"), "nfl");
      const slate = {
        league: "nfl",
        provider: "espn",
        fetchedAt: nowSeconds * 1000,
        delayed: false,
        events: [event],
      } as const;
      const second = {
        ...slate,
        provider: "sportradar",
        events: [{ ...event, providerEventId: "s", homeScore: 0, awayScore: 1 }],
      };
      const primary = { ...slate, events: [event] };
      assert.equal(planResolution(primary, second, nowSeconds).submissions.length, 0);
      assert.equal(
        planResolution({ ...primary, delayed: true }, null, nowSeconds).submissions.length,
        0,
      );
      const suspended = parseEvent(raw("STATUS_SUSPENDED", "in", "1"), "nfl");
      assert.equal(
        planResolution({ ...primary, events: [suspended] }, null, nowSeconds).submissions.length,
        0,
      );
      assert.equal(
        planResolution(
          primary,
          { ...second, events: [{ ...event, providerEventId: "s" }] },
          nowSeconds,
        ).submissions.length,
        2,
      );
      return;
    }
    const outcomes = league.sportId === "soccer" ? [0, 1, 2] : [0, 1];
    const final = read(finalName, "post", "2");
    const plan = (event: typeof final, homeScore: number, delayed = false) =>
      planScheduleResolution({
        league,
        events: [event],
        fetchedAt: nowSeconds * 1000,
        nowSeconds,
        chainId: 5042,
        delayed,
        open: [
          {
            providerEventId: "123",
            outcomes,
            status: "final",
            homeScore,
            awayScore: 0,
            finalDetail: null,
          },
        ],
      });
    const held = plan(final, 1);
    assert.equal(held.submissions.length, 0);
    assert.equal(held.held.length, 1);
    assert.equal(held.freezes.length, outcomes.length);
    assert.equal(plan(final, 2, true).submissions.length, 0);
    assert.equal(plan(read("STATUS_SUSPENDED", "in", "1"), 1).submissions.length, 0);
    assert.equal(plan(final, 2).submissions.length, outcomes.length);
  });
}
