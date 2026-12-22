import assert from "node:assert/strict";
import { test } from "node:test";
import { lifecycleOf } from "../sports/event-lifecycle.ts";
import { anyInPlay, freshMsFor } from "../sports/feed-freshness.ts";
import { parseScheduleEvents } from "./espn-schedule.ts";
import { LEAGUE_REGISTRY } from "./registry.ts";

// Synthetic scoreboards exercise the schedule reader only, never a settlement feed.
const date = "2026-09-14T17:00Z";
const now = Date.parse(date);
for (const league of LEAGUE_REGISTRY) {
  function read(name: string, state: string, score = "0") {
    const competition = {
      status: { type: { name, state, completed: state === "post" } },
      competitors: ["home", "away"].map((homeAway, i) => ({
        homeAway,
        score: i === 0 ? score : "0",
        team: { id: String(i + 1), abbreviation: i ? "AWY" : "HME", displayName: homeAway },
      })),
    };
    const events = [{ id: "123", date, competitions: [competition] }];
    const rows = parseScheduleEvents({ events }, league);
    assert.equal(rows.length, 1);
    return rows[0]!;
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
}
